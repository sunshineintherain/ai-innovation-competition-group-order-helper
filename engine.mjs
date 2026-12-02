// Wall-clock values use the merchant's Malaysia service day, with minute precision.
const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = minutes => [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
const rm = sen => 'RM' + (sen / 100).toFixed(2);
const sum = numbers => numbers.reduce((total, n) => total + n, 0);
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function allocate(total, lines) {
  const gross = sum(lines.map(line => line.amount));
  // A catalogue with free items can still charge an order fee.
  const divisor = BigInt(gross || lines.length);
  const shares = lines.map(({id, amount}, index) => {
    const product = BigInt(total) * BigInt(gross ? amount : 1);
    return {id, index, pay: Number(product / divisor), remainder: product % divisor};
  });
  const spare = total - sum(shares.map(share => share.pay));
  shares.sort((a, b) => a.remainder === b.remainder ? byId(a, b) : a.remainder > b.remainder ? -1 : 1);
  for (let i = 0; i < spare; i++) shares[i].pay++;
  return shares.sort((a, b) => a.index - b.index).map(share => share.pay);
}

// Assign stackable fixed discounts to eligible goods. Residual paths allow a
// broad voucher to move to another item when a narrower voucher needs its item.
function stackDiscount(rules, lines) {
  if (!rules.length) return {value: 0, offers: []};
  const end = 1 + rules.length + lines.length;
  const edges = Array.from({length: end + 1}, () => []);
  function edge(from, to, capacity) {
    const forward = {to, left: capacity, reverse: edges[to].length};
    edges[to].push({to: from, left: 0, reverse: edges[from].length});
    edges[from].push(forward);
    return forward;
  }
  const vouchers = rules.map(({offer, value}, j) => {
    const source = edge(0, j + 1, value);
    lines.forEach((line, i) => {
      if (offer.eligible.includes(line.item)) edge(j + 1, 1 + rules.length + i, line.amount);
    });
    return source;
  });
  lines.forEach((line, i) => edge(1 + rules.length + i, end, line.amount));
  let value = 0;
  while (true) {
    const path = new Map([[0, null]]);
    const queue = [0];
    for (let i = 0; i < queue.length && !path.has(end); i++) {
      const from = queue[i];
      for (const arc of edges[from]) {
        if (arc.left > 0 && !path.has(arc.to)) {
          path.set(arc.to, {from, arc});
          queue.push(arc.to);
        }
      }
    }
    if (!path.has(end)) break;
    let flow = Infinity;
    for (let at = end; at !== 0; at = path.get(at).from) flow = Math.min(flow, path.get(at).arc.left);
    for (let at = end; at !== 0; at = path.get(at).from) {
      const arc = path.get(at).arc;
      arc.left -= flow;
      edges[at][arc.reverse].left += flow;
    }
    value += flow;
  }
  return {value, offers: rules.filter((rule, i) => vouchers[i].left < rule.value).map(rule => rule.offer)};
}

export function quoteOptions(merchant, lines, now) {
  const goods = lines.flatMap(line => line.goods);
  const subtotal = sum(lines.map(line => line.amount));
  const eligibleMinimum = sum(goods.filter(line => line.countsTowardMinimum !== false).map(line => line.amount));
  const minimumShortfall = Math.max(0, (merchant.minimumSubtotal ?? 0) - eligibleMinimum);
  const scope = lines.length === 1 ? 'solo' : 'group';
  const applicable = merchant.offers.filter(offer => offer.scope === 'any' || offer.scope === scope);
  const active = applicable.filter(offer => offer.start <= now && now <= offer.end);
  let shortfall = Infinity;
  const qualified = [];
  const choices = [];
  for (const offer of active) {
    const eligible = sum(goods.filter(line => offer.eligible.includes(line.item)).map(line => line.amount));
    if (eligible < offer.threshold) {
      shortfall = Math.min(shortfall, offer.threshold - eligible);
      continue;
    }
    const value = offer.type === 'fee-waiver' ? merchant.fee : Math.min(eligible, offer.discount, offer.cap ?? Infinity);
    if (value > 0) choices.push({value, offers: [offer]});
    if (value > 0) qualified.push({offer, value});
  }
  const combinable = qualified.filter(rule => rule.offer.stack);
  if (combinable.length > 1) {
    const stack = stackDiscount(combinable, goods);
    if (stack.offers.length > 1) choices.push(stack);
  }
  if (!choices.length) choices.push({value: 0, offers: []});
  const options = choices.sort((a,b) => b.value - a.value).map(({value, offers}) => ({
    id: offers.map(offer=>offer.id).join('+'),
    offers, total: subtotal - value + merchant.fee,
  }));
  return {
    options, minimumShortfall, shortfall,
    expired: applicable.length > 0 && applicable.every(offer => offer.end < now),
  };
}

export function requestGoods(request, merchant) {
  const basket = [{item:request.item, qty:request.qty}, ...(request.addons ?? [])];
  return basket.map(({item, qty}) => {
    const product = merchant.items.find(product => product.id === item);
    return product && {item, qty, amount:product.price * qty, countsTowardMinimum:product.countsTowardMinimum};
  });
}

export function hasStock(merchant, lines) {
  const quantities = new Map();
  for (const {item, qty} of lines) quantities.set(item, (quantities.get(item) ?? 0) + qty);
  return merchant.items.every(item => (quantities.get(item.id) ?? 0) <= (item.stock ?? Infinity));
}

export function inspect(request, merchant, now) {
  if (!merchant) return 'This merchant is unavailable.';
  const item = merchant.items.find(item => item.id === request.item);
  if (!item) return 'This item is unavailable.';
  if (request.point !== merchant.point) return 'This pickup point is incompatible with the merchant.';
  if (request.date < now.slice(0,10)) return 'Your pickup window has expired.';
  if (request.date > now.slice(0,10)) return 'Waiting for the merchant to accept orders on your pickup date.';
  if (now.slice(11) < merchant.open) return 'Waiting for the merchant to open.';
  if (now.slice(11) > merchant.cutoff) return 'The order cutoff has passed.';
  if (request.earliest > request.latest) return 'The pickup window ends before it starts.';
  if (now.slice(11) > request.latest) return 'Your pickup window has expired.';
  if (request.assistant && merchant.pickupSlots && !merchant.pickupSlots.includes(request.earliest))
    return '该取货时段已取消。';
  const from = Math.max(minute(request.earliest), minute(now.slice(11)) + merchant.prep);
  const to = Math.min(minute(request.latest), minute(merchant.close));
  if (from > to) return 'Merchant preparation or closing time falls outside your pickup window.';
  const goods = requestGoods(request, merchant);
  if (goods.some(product=>!product) || !hasStock(merchant, goods)) return '该商品库存不足或已下架。';
  const line = {...request, goods, amount: sum(goods.map(product=>product.amount)), from, to};
  const solo = quoteOptions(merchant, [line], now);
  line.solo = solo.minimumShortfall ? {minimumShortfall:solo.minimumShortfall} : solo.options[0];
  return line;
}

function plan(candidates, size) {
  const memo = new Map([[0, {enabled: 0, saving: 0, assistantCount: 0, groups: [], times: []}]]);
  function best(mask) {
    if (memo.has(mask)) return memo.get(mask);
    const bit = mask & -mask;
    let winner = best(mask ^ bit);
    for (let rest = mask ^ bit; rest; rest = (rest - 1) & (mask ^ bit)) {
      const key = rest | bit;
      const candidate = candidates.get(key);
      if (!candidate) continue;
      const {group, enabled, comparableSaving} = candidate;
      const others = best(mask ^ key);
      const enabledTotal = enabled + others.enabled;
      const saving = comparableSaving + others.saving;
      const assistantCount = (group.assistant ? group.ids.length : 0) + others.assistantCount;
      if (enabledTotal < winner.enabled || (enabledTotal === winner.enabled && saving < winner.saving)) continue;
      const times = [...others.times, group.pickup].sort();
      if (enabledTotal === winner.enabled && saving === winner.saving &&
          (assistantCount < winner.assistantCount || (assistantCount === winner.assistantCount && times.join(',') >= winner.times.join(',')))) continue;
      winner = {enabled: enabledTotal, saving, assistantCount, groups: [group, ...others.groups], times};
    }
    memo.set(mask, winner);
    return winner;
  }
  return best((1 << size) - 1).groups;
}

export function evaluate({merchants, requests, now}) {
  if (requests.length > 12) throw new RangeError('This board supports up to 12 active requests.');
  if (new Set(requests.map(r => r.id)).size !== requests.length) throw new Error('Request IDs must be unique.');
  const waiting = Object.create(null);
  const pools = new Map();
  const groups = [];
  const activity = [`Checked ${requests.length} pickup request${requests.length === 1 ? '' : 's'} against the catalog.`];
  let checked = 0, conflicting = 0, priced = 0;
  for (const request of [...requests].sort(byId)) {
    const merchant = merchants.find(merchant => merchant.id === request.merchant);
    const line = inspect(request, merchant, now);
    if (typeof line === 'string') {
      waiting[request.id] = line;
      continue;
    }
    if (!pools.has(merchant)) pools.set(merchant, []);
    pools.get(merchant).push(line);
  }
  for (const [merchant, pool] of pools) {
    const candidates = new Map();
    const reasons = new Map();
    function note(lines, rank, text) {
      for (const {id} of lines) if (!reasons.has(id) || rank > reasons.get(id).rank) reasons.set(id, {rank, text});
    }
    for (let mask = 1; mask < (1 << pool.length); mask++) {
      if ((mask & (mask - 1)) === 0) continue;
      const lines = pool.filter((_, i) => mask & (1 << i));
      const assistant = lines.some(line => line.assistant);
      const automatic = lines.every(line => line.assistant);
      if (assistant && lines.length !== 2) continue;
      if (lines.some(line=>line.targetPeer && !lines.some(peer=>peer.id===line.targetPeer))) continue;
      if (lines.some(line=>line.manualMatch) && !lines.some(line=>line.targetPeer)) continue;
      const owners = lines.map(line => line.owner).filter(Boolean);
      if (new Set(owners).size !== owners.length) continue;
      let from = Math.max(...lines.map(line => line.from));
      let to = Math.min(...lines.map(line => line.to));
      checked++;
      if (from > to) {
        conflicting++;
        note(lines, 1, 'Your pickup windows do not overlap.');
        continue;
      }
      if (merchant.pickupSlots) {
        const common = merchant.pickupSlots.map(minute).filter(slot=>from<=slot && slot<=to);
        if (!common.length) {
          note(lines,1,'没有共同可用的店铺取货时段。');
          continue;
        }
        from = to = Math.min(...common);
      }
      priced++;
      if (!hasStock(merchant, lines.flatMap(line=>line.goods))) {
        note(lines, 5, '该组合的商品库存不足。');
        continue;
      }
      const pricing = quoteOptions(merchant, lines, now);
      if (pricing.minimumShortfall) {
        note(lines, 3, '合单商品小计还差 '+rm(pricing.minimumShortfall)+' 才达到最低起送金额。');
        continue;
      }
      const selections = lines.filter(line=>line.offerSelection).map(line=>line.offerSelection);
      const compatible = pricing.options.filter(option=>selections.every(id=>id===option.id));
      const options = lines.some(line=>line.manualMatch && line.targetPeer) ? compatible.slice(0,1) : compatible;
      if (!options.length) {
        note(lines, 5, '已选优惠无法用于当前组合。');
        continue;
      }
      const bill = {...pricing, ...options[0]};
      // 取餐人：愿意帮忙把整单拿回来的那位。
      // 主动认领（willPickup）只负责派活，配送费照旧大家一起分；
      // 只有「本来没人愿意、平台补贴请人」时（pickupIncentive），他才不参与配送费分摊，
      // 差额记为平台补贴，其他成员的金额保持不变，不会打乱他们已经看到的报价。
      const incentiveIndex = lines.findIndex(line => line.willPickup === true && line.pickupIncentive === true);
      const pickerIndex = incentiveIndex >= 0 ? incentiveIndex : lines.findIndex(line => line.willPickup === true);
      const runner = pickerIndex >= 0 && lines.length > 1 ? pickerIndex : -1;
      const feeShare = runner >= 0 && lines[runner].pickupIncentive === true ? allocate(merchant.fee, lines)[runner] : 0;
      const payments = allocate(bill.total, lines).map((pay, i) => (i === runner ? pay - feeShare : pay));
      const rows = lines.map((line, i) => ({
        id: line.id, solo: line.solo.total ?? null, pay: payments[i],
        saving: line.solo.minimumShortfall ? null : line.solo.total - payments[i],
      }));
      const enabled = rows.filter(row => row.solo === null).length;
      const comparableSaving = sum(rows.map(row => row.saving ?? 0));
      const overBudget = lines.some((line, i) =>
        (line.budgetTotal != null && payments[i] > line.budgetTotal) ||
        (line.budgetPerItem != null && payments[i] > line.budgetPerItem * line.qty));
      if (overBudget) {
        note(lines, 5, '分摊后的应付金额超过成员预算。');
        continue;
      }
      const losing = rows.find(row => row.saving !== null && row.saving < 0);
      const under = rows.find((row, i) => lines[i].minSaving > 0 && (row.saving ?? 0) < lines[i].minSaving);
      if ((!automatic && losing) || under ||
          (!enabled && comparableSaving <= 0 && (!automatic || (!bill.offers.length && Number.isFinite(bill.shortfall))))) {
        if (losing) {
          const index = rows.indexOf(losing);
          note(lines, 5, `${lines[index].alias} would pay ${rm(-losing.saving)} more than ordering alone.`);
        } else if (under?.saving === null) {
          note(lines, 4, '有成员的单点金额低于起送门槛，无法核算其要求的最低节省金额。');
        } else if (under && (enabled || comparableSaving > 0)) {
          note(lines, 4, `The split falls below ${lines[rows.indexOf(under)].alias}'s minimum saving.`);
        } else if (Number.isFinite(bill.shortfall)) {
          note(lines, 3 + 1 / (1 + bill.shortfall), `${rm(bill.shortfall)} more in eligible items would unlock an offer.`);
        } else {
          note(lines, 2, bill.expired ? 'The offer has expired. This group would have no net saving.' : 'This group would have no net saving over the best solo prices.');
        }
        continue;
      }
      const pickup = clock(from);
      const deadline = Math.min(minute(merchant.cutoff), from - merchant.prep, ...bill.offers
        .filter(offer => offer.end.slice(0,10) === now.slice(0,10)).map(offer => minute(offer.end.slice(11))));
      const offer = bill.offers.map(offer => offer.name).join(' + ') || (enabled ? '达到最低起送金额' : 'Shared order fee');
      const group = {ids: rows.map(row => row.id), pickup, until: clock(to), deadline: clock(deadline),
        offer, offerIds: bill.offers.map(rule => rule.id), total: sum(payments), saving: enabled ? null : comparableSaving, rows,
        ...(runner >= 0 ? {runner: lines[runner].id, ...(feeShare > 0 ? {feeSubsidy: feeShare} : {})} : {}),
        reason: enabled ? `合单达到 ${rm(merchant.minimumSubtotal)} 起送门槛，${enabled} 位成员单点无法起送。`
          : `All ${lines.length} can collect at ${pickup} and together save ${rm(comparableSaving)} against their best solo prices.`};
      if (assistant) {
        group.assistant = true;
        group.automatic = automatic;
        group.choices = options.map(option => ({
          id:option.id, name:option.offers.map(offer=>offer.name).join(' + '), total:option.total - feeShare,
          payments:allocate(option.total, lines).map((pay, i) => (i === runner ? pay - feeShare : pay)),
        }));
        if (!automatic) group.choices = group.choices.filter(option => lines.every((line,i) => {
          const pay = option.payments[i];
          return (line.solo.total == null || line.solo.total - pay >= line.minSaving) &&
            (line.budgetTotal == null || pay <= line.budgetTotal) &&
            (line.budgetPerItem == null || pay <= line.budgetPerItem * line.qty);
        }));
      }
      candidates.set(mask, {group, enabled, comparableSaving:automatic ? Math.max(0, comparableSaving) : comparableSaving});
      note(lines, 6, 'Another feasible group was selected for the board.');
    }
    const selected = plan(candidates, pool.length);
    groups.push(...selected);
    const matched = new Set(selected.flatMap(group => group.ids));
    for (const line of pool) if (!matched.has(line.id)) waiting[line.id] = reasons.get(line.id)?.text ?? 'Waiting for another request at this merchant and pickup point.';
  }
  if (checked) activity.push(`Checked ${checked} candidate combination${checked === 1 ? '' : 's'} for a common pickup window.`);
  if (conflicting) activity.push(`Excluded ${conflicting} combination${conflicting === 1 ? '' : 's'} with incompatible pickup times.`);
  if (priced) activity.push(`Compared ${priced} shared quote${priced === 1 ? '' : 's'} with the best solo prices, including fees.`);
  for (const group of groups) activity.push(`Proposed ${group.ids.length} members at ${group.pickup}. ${group.reason}`);
  return {groups, waiting, activity};
}
