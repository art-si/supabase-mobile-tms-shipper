import { isRecord } from '@mobile-core/api-values'
import { isRecordId } from '@mobile-core/record-id'
import { formatCnyAmount } from '@mobile-core/money'
import type { Row } from '@/api/business'

// The generic workflow snapshot uses context keys. Dedicated snapshots supply Chinese labels.
const labels: Record<string, string> = {
  amount: '金额', totalAmount: '合计金额', requestedAmount: '申请金额', loanAmount: '借款金额',
  repaymentAmount: '还款金额', reimbursementAmount: '报销金额', loanOffsetAmount: '冲借款金额',
  cashAmount: '应付现金', settledAmount: '已结算金额', statementAmount: '对账金额', contractAmount: '合同金额',
  loanNo: '借款单号', applicationNo: '申请单号', repaymentNo: '还款单号', reimbursementNo: '报销单号',
  documentNo: '单据编号', invoiceNo: '发票号码', quoteNo: '报价单号', quotationNo: '报价单号',
  waybillNo: '运单号', orderNo: '订单号', statementNo: '对账单号', contractNo: '合同编号',
  itemCount: '明细数', payeeCount: '收款账户数', waybillCount: '运单数量', costCount: '费用明细数',
  statementCount: '对账单数量', estimatedDays: '预计天数', plannedPaymentDate: '计划付款日期',
  applicationDate: '申请日期', reimbursementDate: '报销日期', repaymentDate: '还款日期',
  expenseItemName: '费用项目', expenseDepartmentName: '费用部门', occurredOn: '发生日期',
  reason: '事由', purpose: '用途', applicantName: '申请人', paymentMethod: '付款方式',
  carrierName: '承运商名称', customerName: '客户名称', counterpartyName: '交易对方',
  direction: '发票方向', invoiceType: '发票类型', taxRate: '税率', currencyCode: '币种'
}
const numbers: Record<string, string> = {
  fms_travel_loan: '借款单号', fms_travel_application: '申请单号', fms_travel_repayment: '还款单号',
  tms_expense_reimbursement: '报销单号', tms_invoice: '发票号码'
}
const privateLabel = /账号|帐号|账户(?!数)|卡号|银行|开户|流水|密码|密钥|证件|身份证|电话|手机|邮箱|地址|工资|薪资|税号|凭证原文|隐私|隐藏|敏感|token|secret|password|bank_?account|account_?no|phone|email/i

function text(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value !== 'string') return ''
  let raw = value.trim()
  // PostgreSQL value::text serializes a string as a JSON scalar. Never stringify nested data.
  if (raw.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed !== 'string') return ''
      raw = parsed.trim()
    } catch { return '' }
  }
  if (!raw || raw === 'null' || raw.startsWith('{') || raw.startsWith('[') || isRecordId(raw)) return ''
  return raw === 'true' ? '是' : raw === 'false' ? '否' : raw
}

function amount(value: string, currency: string) {
  if (/^[*•—-]+$/.test(value)) return value
  const raw = value.replace(/^[¥￥]\s*/, '')
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) return ''
  const decimal = raw.replace(/,/g, '')
  if (!Number.isFinite(Number(decimal))) return ''
  if (/^[A-Z]{3}$/.test(currency) && currency !== 'CNY') return currency + ' ' + Number(decimal).toFixed(2)
  return formatCnyAmount(decimal)
}

function labelFor(key: string, kind: string) {
  if (key === 'totalAmount' && kind === 'tms_expense_reimbursement') return '报销金额'
  if (key === 'totalAmount' && kind === 'tms_invoice') return '价税合计'
  if (key === 'itemCount' && kind === 'fms_travel_application') return '行程段数'
  if (Object.prototype.hasOwnProperty.call(labels, key)) return labels[key]
  return /[\u3400-\u9fff]/.test(key) && !/ID$/i.test(key) ? key : ''
}

export function approvalFacts(snapshot: Row) {
  const facts: { label: string; value: string }[] = []
  const kind = text(snapshot.businessType ?? snapshot.business_type)
  const currency = text(snapshot.currencyCode ?? snapshot.currency_code)
  const no = text(snapshot.businessNo ?? snapshot.business_no)
  if (no) facts.push({ label: Object.prototype.hasOwnProperty.call(numbers, kind) ? numbers[kind] : '业务单号', value: no })
  for (const group of [snapshot.metrics, snapshot.fields]) {
    if (!Array.isArray(group)) continue
    for (const item of group) {
      if (!isRecord(item)) continue
      const raw = text(item.label || item.key)
      const key = raw.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
      const label = labelFor(key, kind)
      const access = item.access ?? item.accessLevel ?? item.access_level
      if (!label || privateLabel.test(raw) || privateLabel.test(text(item.key)) ||
        item.hidden || item.isHidden || item.is_hidden || item.visible === false || item.sensitive || item.isSensitive || item.is_sensitive ||
        (access && access !== 'read' && access !== 'edit' && access !== 'masked')) continue
      const value = item.masked || item.isMasked || item.is_masked || access === 'masked' ? '***' : text(item.value)
      const display = /金额|合计|应付现金/.test(label) ? amount(value, currency) : value
      if (display && !facts.some(f => f.label === label && f.value === display)) facts.push({ label, value: display })
    }
  }
  if (Array.isArray(snapshot.warnings)) for (const warning of snapshot.warnings) {
    const value = text(warning)
    if (value) facts.push({ label: '提示', value })
  }
  return facts
}
