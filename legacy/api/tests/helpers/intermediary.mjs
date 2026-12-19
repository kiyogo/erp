export function withCardChannel(policy) {
  const gateway = policy.paymentChannels.find(channel => channel.code === 'payment_gateway');
  policy.paymentChannels.push({
    ...gateway, code: 'thesieure', name: 'TheSieuRe', provider: 'thesieure',
    feePercent: 15, settlementKeywords: ['THESIEURE'],
  });
  return policy;
}
