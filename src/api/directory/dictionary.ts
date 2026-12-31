import { readWebDictionary, type WebDictionaryOption } from '@mobile-core/web-dictionary'
import { request } from '../supabase'

// These four columns have database CHECK constraints. Labels, active values
// and order still come from Dictionary Management.
const constrained: Partial<Record<Code, string[]>> = {
  tmsInvoiceDirection: ['output', 'input'],
  tmsInvoiceType: ['vat_special', 'vat_ordinary', 'electronic'],
  tmsExpenseClassification: ['normal', 'abnormal'],
  tmsCashPaymentMethod: ['bank_transfer', 'cash', 'wechat', 'alipay', 'other']
}
type Code = 'tmsInvoiceDirection' | 'tmsInvoiceType' | 'tmsExpenseClassification' | 'tmsCashPaymentMethod'
  | 'arSettlementMethod' | 'tmsExpensePaymentChannel' | 'fmsTravelTransportMode'
  | 'tmsDispatchOperatorMode' | 'tmsWaybillSplitBasis' | 'tmsOrderStatus'
export type Choice = WebDictionaryOption & { disabled?: boolean }

export async function dictionaryOptions(token: string, code: Code, original: string | string[] = ''): Promise<Choice[]> {
  const read = (path: string) => request<unknown>(path, {}, token, 'GET')
  const allowed = constrained[code]
  const options: Choice[] = (await readWebDictionary(read, code)).filter(row => !allowed || allowed.includes(row.id))
  for (const id of Array.isArray(original) ? original : [original]) {
    if (!id || options.some(row => row.id === id)) continue
    const [previous] = await readWebDictionary(read, code, { historicalValue: id })
    options.push({ id, name: (previous?.name || id) + '（已停用）', disabled: true })
  }
  return options
}

export function activeChoice(options: Choice[], id: string) {
  return options.some(option => !option.disabled && option.id === id)
}

// 司机签收后、收车前为 signed。旧字典有时缺项或将该值标为“待签收”。
// 仅修正查询标签，保留租户其他自定义名称和制单选项。
export async function orderStatusFilters(token: string): Promise<Choice[]> {
  const options = await dictionaryOptions(token, 'tmsOrderStatus')
  const signed = options.find(option => option.id === 'signed')
  if (signed?.name === '待签收') signed.name = '已签收'
  if (!signed) {
    const index = options.findIndex(option => option.id === 'completed')
    options.splice(index < 0 ? options.length : index, 0, { id: 'signed', name: '已签收' })
  }
  return options
}

export function defaultChoice(options: Choice[], preferred: string) {
  return activeChoice(options, preferred) ? preferred : options.find(option => !option.disabled)?.id || ''
}
