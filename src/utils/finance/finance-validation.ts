import { isIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { cents, field, isAr, isPayment, lineOptions, option, requiresFund, value, type Choices, type Draft, type FinanceRoute } from './finance'

export function validateDraft(route: FinanceRoute, draft: Draft, options: Choices, currentBook = '') {
  const { key, action } = route
  const accountOnly = action === 'accounts'
  if (!accountOnly) {
    if (!isIsoCalendarDate(draft.date)) return '请核对业务日期。'
    if (!option(options.organization, draft.organization)) return '请选择结算组织。'
    if (!option(options.currency, draft.currency)) return '请选择启用的币种。'
    if (key !== 'receipt' && !option(options.type, draft.type)) return '请选择单据类型。'
    if (isPayment(key)) {
      if (!draft.reason.trim()) return '请填写付款事由。'
      if (draft.fee && !cents(draft.fee) && !/^0(?:\.00?)?$/.test(draft.fee)) return '请核对手续费，最多保留两位小数。'
    } else if (!option(options.party, draft.party)) return key === 'payable' ? '请选择供应商。' : '请选择客户。'
    if (key === 'payable' && (!isIsoCalendarDate(draft.due) || draft.due < draft.date)) return '付款到期日不能早于业务日期。'
    if (isAr(key) && !option(options.method, draft.method)) return '请选择启用的结算方式。'
    if (key === 'receipt' && !options.fund.some(row => row.id === draft.fund &&
      value(row, 'currency_code') === draft.currency)) return '请选择与收款币种一致的资金账户。'
    if (draft.term && !option(options.term, draft.term)) return '请重新选择收付款条件。'
  }
  if (!draft.lines.length || draft.lines.length > (isPayment(key) ? 200 : 500)) return '请核对单据明细行数。'
  const books = new Set<string>()
  const used = new Map<string, number>()
  if (currentBook) books.add(currentBook)
  for (const [index, line] of draft.lines.entries()) {
    const prefix = '明细 ' + (index + 1) + ' · '
    if (!cents(line.amount)) return prefix + '请输入大于零的金额，最多保留两位小数。'
    if (!accountOnly && line.project && !option(options.project, line.project)) return prefix + '项目已停用，请重新选择。'
    if (isPayment(key)) {
      const { source, funds, banks, purposes, category } = lineOptions(options, line, draft.currency, currentBook)
      if (!accountOnly) {
        if (line.source && !source) return prefix + '应付来源已变更，请重新选择。'
        if (source) {
          const amount = (used.get(line.source) || 0) + cents(line.amount)
          if (amount > cents(source.amount)) return prefix + '付款合计超过来源应付可用额度。'
          used.set(line.source, amount)
          const book = value(source, 'account_set_id')
          if (book) books.add(book)
        } else if (!option(options.party, line.supplier)) return prefix + '请选择供应商或关联应付单。'
        if (!option(purposes, line.purpose)) return prefix + '请选择适用的付款用途。'
        if (line.bank && !option(banks, line.bank)) return prefix + '请重新选择收款银行。'
      }
      if (!category) return prefix + '请选择启用的结算方式。'
      const virtual = category === 'bill' || category === 'virtual'
      if (virtual && cents(draft.fee)) return '票据或虚拟结算不能登记手续费。'
      const account = option(funds, line.fund)
      if (!account && (line.fund || requiresFund(key, category))) return prefix + '请选择匹配当前币种和结算方式的付款账户。'
      const book = value(account || {}, 'account_set_id')
      if (book) books.add(book)
      if (books.size > 1) return '明细分属不同账套，请分开制单。'
    }
    if (key === 'payable' || key === 'receivable') {
      if (!line.description.trim()) return prefix + '请填写物料或服务说明。'
      if (!/^\d{1,3}(\.\d{1,4})?$/.test(line.tax) || Number(line.tax) > 100) return prefix + '请填写 0 到 100 之间的税率。'
      if (key === 'payable') {
        const type = option(options.type, draft.type)
        const material = option(options.material, line.material)
        if (!material && (line.material || field(type || {}, 'standard_purchase'))) return prefix + '请选择采购物料。'
        if (!option(options.unit, line.unit) || (material && value(material, 'inventory_unit_id') !== line.unit)) return prefix + '请核对库存单位。'
        if (!/^\d{1,10}(\.\d{1,6})?$/.test(line.quantity) || Number(line.quantity) <= 0) return prefix + '请输入正确的数量。'
        if (!option(options.tax, line.tax)) return prefix + '请选择可用税率。'
      }
    }
  }
  return ''
}
