const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {launchBrowser} = require('./browser-members.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-competition-replan-'));
  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: path.resolve(__dirname, '..'),
    env: {...process.env, PORT: '0', CAMPUS_STATE: path.join(dir, 'state.json')},
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    const [message] = await once(proc.stdout, 'data');
    const url = message.toString().trim().split(' ').at(-1);
    browser = await launchBrowser();
    const errors = [];

    async function openDemo(context, width = 1366) {
      const page = await context.newPage();
      await page.setViewportSize({width, height: 860});
      page.setDefaultTimeout(8000);
      page.on('pageerror', err => errors.push(err.message));
      await page.goto(url + '/competition');
      await page.locator('#student').waitFor();
      return page;
    }

    async function assertNoOverflow(page, label) {
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.ok(
        metrics.scrollWidth <= metrics.innerWidth,
        `Horizontal overflow (${label}): scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
      );
    }

    async function sendChat(page, text) {
      const before = await page.locator('.history .user').count();
      await page.locator('.composer input[name="message"]').fill(text);
      await page.locator('.composer button').click();
      await page.locator('.history .user').nth(before).waitFor();
    }

    async function waitForNotBusy(page) {
      await page.waitForFunction(() => !document.querySelector('#workspace')?.hasAttribute('aria-busy'));
    }

    async function fireScenarioControl(page, type) {
      await page.locator(`[data-sc-fire="${type}"]`).click();
      await waitForNotBusy(page);
    }

    async function postCompetition(page, body) {
      return page.evaluate(async payload => {
        const res = await fetch('/api/competition', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);
        return {status: res.status, data};
      }, body);
    }

    // 1. Desktop (1366px): collapsible Scenario Controls, Partner leaves, New partner arrives, Product sold out, Promotion expires, Price increases, No solution, Duplicate event
    const ctxMain = await browser.newContext();
    const page = await openDemo(ctxMain, 1366);
    await assertNoOverflow(page, 'desktop initial');

    const scDetails = page.locator('details.scenario-controls');
    await scDetails.waitFor();
    assert.equal(await scDetails.evaluate(el => el.open), false, 'Scenario Controls should start collapsed');

    await scDetails.locator('summary').click();
    assert.equal(await scDetails.evaluate(el => el.open), true, 'Scenario Controls should expand on click');
    for (const label of [
      'Partner leaves',
      'Product sold out',
      'Price increases',
      'New partner arrives',
      'Promotion expires',
      'Reset scenario',
    ]) {
      await page.locator('.scenario-controls button', {hasText: label}).waitFor();
    }
    await assertNoOverflow(page, 'desktop Scenario Controls open');

    // 2. Partner leaves
    await sendChat(page, 'One Milk Tea at 18:30 under RM12');
    await page.locator('.quotes [data-op="join"]').first().waitFor();
    const oldJoinRef = await page.locator('.quotes [data-op="join"]').first().getAttribute('data-value');
    assert.ok(oldJoinRef, 'Expected a join quote ref');
    assert.match(await page.locator('.quotes').innerText(), /RM 6\.50/);

    await fireScenarioControl(page, 'partner-leaves');
    assert.equal(await scDetails.evaluate(el => el.open), true, 'Scenario Controls should stay open after event');

    const replan = page.getByRole('region', {name: 'Plan update'});
    await replan.waitFor();
    const partnerLeftText = await replan.innerText();
    for (const heading of [
      /What happened/,
      /Previous plan/,
      /New plan/,
      /What stayed the same/,
      /What changed/,
      /Next action/,
      /RM 6\.50/,
      /RM 9\.50/,
    ]) {
      assert.match(partnerLeftText, heading);
    }
    await page.getByText('No orders yet.', {exact: true}).waitFor();
    await assertNoOverflow(page, 'desktop replan card + Scenario Controls');

    // Old join quote ref must be rejected with HTTP 409
    const staleJoinRes = await postCompetition(page, {
      op: 'join',
      ref: oldJoinRef,
      expectedStudent: 'alex',
      lang: 'en',
    });
    assert.equal(staleJoinRes.status, 409, 'Stale join quote after partner-leaves must return 409');
    await page.getByText('No orders yet.', {exact: true}).waitFor();

    // Mobile overflow checks (375px and 390px) with Scenario Controls open AND Replan card visible
    for (const width of [375, 390]) {
      await page.setViewportSize({width, height: 860});
      await assertNoOverflow(page, `mobile ${width}px with Scenario Controls + Replan card`);
    }
    await page.setViewportSize({width: 1366, height: 860});

    // 3. New partner arrives -> updates back to RM 6.50 join plan without auto-joining
    await fireScenarioControl(page, 'new-partner-joins');
    await replan.waitFor();
    const newPartnerText = await replan.innerText();
    assert.match(newPartnerText, /RM 6\.50/);
    assert.match(newPartnerText, /Joining an existing group|Join this group/);
    await page.getByText('No orders yet.', {exact: true}).waitFor();

    const preSoldOutRef = await page.locator('.quotes [data-op="join"], .quotes [data-op="start"]').first().getAttribute('data-value');
    assert.ok(preSoldOutRef, 'Expected quote ref before product-sold-out');

    // 4. Product sold out on Milk Tea -> updates to available item (Lemon Tea), Milk Tea shows 0 in stock, old quote blocked with 409
    await page.locator('[data-sc-control="product-sold-out"][data-sc-field="itemId"]').selectOption('milk-tea');
    await fireScenarioControl(page, 'product-sold-out');
    await replan.waitFor();
    const soldOutText = await replan.innerText();
    assert.match(soldOutText, /Lemon Tea/);
    assert.match(await page.locator('.menu').innerText(), /Milk Tea\s+\b0 in stock/);
    await page.getByText('No orders yet.', {exact: true}).waitFor();

    const staleSoldOutRes = await postCompetition(page, {
      op: 'join',
      ref: preSoldOutRef,
      expectedStudent: 'alex',
      lang: 'en',
    });
    assert.equal(staleSoldOutRes.status, 409, 'Stale quote after product-sold-out must return 409');

    // 5. Promotion expires & Price increases after Reset scenario
    await fireScenarioControl(page, 'reset-scenario');
    await sendChat(page, 'One Milk Tea at 18:30 under RM12');
    await page.locator('.quotes [data-op="join"]').first().waitFor();
    assert.match(await page.locator('.quotes').innerText(), /RM 6\.50/);

    await fireScenarioControl(page, 'promotion-expires');
    await replan.waitFor();
    const promoExpiredText = await replan.innerText();
    assert.match(promoExpiredText, /RM 6\.50/);
    assert.match(promoExpiredText, /RM 8\.00/);
    await page.getByText('No orders yet.', {exact: true}).waitFor();

    await fireScenarioControl(page, 'price-increases');
    await replan.waitFor();
    const priceIncText = await replan.innerText();
    assert.match(priceIncText, /RM 8\.00/);
    assert.match(priceIncText, /RM 10\.00/);
    await page.getByText('No orders yet.', {exact: true}).waitFor();

    // 6. Rejected strategy preserved + No solution explanation
    await fireScenarioControl(page, 'reset-scenario');
    await sendChat(page, 'One Milk Tea at 18:30 under RM7');
    await sendChat(page, 'No add-ons and no store changes');
    await fireScenarioControl(page, 'partner-leaves');
    await replan.waitFor();
    const noPlanText = await replan.innerText();
    assert.match(noPlanText, /No matching plan/);
    assert.match(noPlanText, /RM 7\.00/);
    assert.match(noPlanText, /no add-ons/i);
    assert.match(noPlanText, /no store changes/i);
    await page.getByText('No orders yet.', {exact: true}).waitFor();

    // 7. Duplicate event: same eventKey twice returns duplicate notice, does not increment seq, does not add a second change card, 0 orders
    await fireScenarioControl(page, 'reset-scenario');
    await sendChat(page, 'One Milk Tea at 18:30 under RM12');
    const promoMerchantId = await page.locator('[data-sc-control="promotion-expires"][data-sc-field="merchantId"]').inputValue();
    const promoOfferId = await page.locator('[data-sc-control="promotion-expires"][data-sc-field="offerId"]').inputValue();
    const dupKey = 'dup-e2e-key-001';
    const firstEvt = await postCompetition(page, {
      op: 'scenario-event',
      type: 'promotion-expires',
      target: {merchantId: promoMerchantId, offerId: promoOfferId},
      expectedSeq: 0,
      eventKey: dupKey,
      expectedStudent: 'alex',
      lang: 'en',
    });
    assert.equal(firstEvt.status, 200, `Expected 200 for first scenario-event, got ${firstEvt.status}: ${JSON.stringify(firstEvt.data)}`);
    assert.equal(firstEvt.data.scenarioControls.seq, 1);
    const changeCountAfterFirst = firstEvt.data.history.filter(h => h.role === 'change').length;
    assert.equal(changeCountAfterFirst, 1);

    const secondEvt = await postCompetition(page, {
      op: 'scenario-event',
      type: 'promotion-expires',
      target: {merchantId: promoMerchantId, offerId: promoOfferId},
      expectedSeq: 1,
      eventKey: dupKey,
      expectedStudent: 'alex',
      lang: 'en',
    });
    assert.equal(secondEvt.status, 200);
    assert.equal(secondEvt.data.eventNotice?.kind, 'duplicate');
    assert.equal(secondEvt.data.scenarioControls.seq, 1, 'Duplicate event must not increment seq');
    assert.equal(
      secondEvt.data.history.filter(h => h.role === 'change').length,
      changeCountAfterFirst,
      'Duplicate event must not add a second change card',
    );
    assert.equal(secondEvt.data.orders.length, 0, 'Duplicate event must create 0 orders');

    await ctxMain.close();

    // 8. Two independent browser contexts A and B: mutations in A never affect B
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await openDemo(ctxA, 1366);
    const pageB = await openDemo(ctxB, 390);

    await sendChat(pageA, 'One Milk Tea at 18:30 under RM12');
    await sendChat(pageB, 'One Milk Tea at 18:30 under RM12');
    assert.match(await pageA.locator('.quotes').innerText(), /RM 6\.50/);
    assert.match(await pageB.locator('.quotes').innerText(), /RM 6\.50/);

    await pageA.locator('details.scenario-controls summary').click();
    await pageA.locator('[data-sc-control="product-sold-out"][data-sc-field="itemId"]').selectOption('milk-tea');
    await fireScenarioControl(pageA, 'product-sold-out');
    await fireScenarioControl(pageA, 'partner-leaves');
    assert.match(await pageA.locator('.menu').innerText(), /Milk Tea\s+\b0 in stock/);
    await pageA.getByRole('region', {name: 'Plan update'}).waitFor();

    // Reload both contexts and verify full isolation
    await pageA.reload();
    await pageA.locator('#student').waitFor();
    await pageB.reload();
    await pageB.locator('#student').waitFor();

    assert.match(await pageA.locator('.menu').innerText(), /Milk Tea\s+\b0 in stock/);
    await pageA.getByRole('region', {name: 'Plan update'}).waitFor();

    assert.doesNotMatch(await pageB.locator('.menu').innerText(), /Milk Tea\s+\b0 in stock/);
    assert.match(await pageB.locator('.menu').innerText(), /Milk Tea\s+12 in stock/);
    assert.match(await pageB.locator('.quotes').innerText(), /RM 6\.50/);
    assert.equal(await pageB.getByRole('region', {name: 'Plan update'}).count(), 0);
    assert.match(await pageB.locator('aside').innerText(), /Emma/);
    await assertNoOverflow(pageB, 'context B mobile 390px after reload');

    await ctxA.close();
    await ctxB.close();

    assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`);
    console.log('PASS browser-competition-replan: desktop/mobile overflow, 6 scenario controls, replanning card, stale 409, no-solution, duplicate guard, and 2-context isolation.');
  } finally {
    if (browser) await browser.close();
    if (proc.exitCode === null) {
      const exit = once(proc, 'exit');
      proc.kill();
      await exit;
    }
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
