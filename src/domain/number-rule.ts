const documents: Record<string, string> = {
  'fms.travel_loan': '借款单',
  'fms.travel_loan_payment': '借款付款单',
  'fms.travel_repayment': '还款单',
  'fms.travel_application': '出差申请单',
  'tms.expense_reimbursement': '费用报销单',
  'tms.expense_payment': '费用付款单',
}

// Translate only known server diagnostics. Do not expose SQL messages or tenant data.
export function numberRuleMessage(body: unknown) {
  if (!body || typeof body !== 'object' || !('message' in body) || typeof body.message !== 'string') return
  const key = /^未找到已启用的编号规则[：:]\s*([a-z]+\.[a-z_]+)$/.exec(body.message.trim())?.[1]
  if (key && documents[key]) return '当前租户未启用' + documents[key] + '编号，请联系管理员在平台管理的“编号规则”中配置。'
}
