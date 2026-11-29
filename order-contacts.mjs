export function completedContacts(state, user, board, group) {
  if (group.status !== 'complete') return [];
  const orders = group.ids.map(id => board.requests.find(request => request.id === id));
  if (!orders.every(order => order?.owner) || !orders.some(order => order.owner === user.id)) return [];
  return orders.filter(order => order.owner !== user.id).map(order => {
    const account = state.accounts.find(account => account.id === order.owner);
    const number = account?.whatsapp ?? state.adminWhatsApp?.[order.owner];
    const whatsapp = typeof number === 'string' && /^\+[1-9]\d{6,14}$/.test(number) ? number : undefined;
    return {nickname: account?.name ?? order.alias ?? '拼单成员', ...(whatsapp ? {whatsapp} : {})};
  });
}
