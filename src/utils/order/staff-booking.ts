export type Choice = { id: string; name: string }
export interface OrderContract extends Choice { customerId: string; number: string }
export interface ContractLine extends Choice {
  contractId: string
  cargoId: string | null
  cargoCode: string
  unit: string
  unitPrice: number | null
}
export type Side = 'shipping' | 'receiving'
export type Customer = Choice & { contact: string; phone: string; address: string; code: string; longitude?: string; latitude?: string }
export type Vehicle = Choice & { category: string; length: number | null; volume: number | null; tons: number | null }
export const orderFields = [
  ['delivery', '配送方式', 'tmsOrderDeliveryMethod', 'door'],
  ['mode', '运输方式', 'tmsOrderTransportMode', 'road'],
  ['load', '装载类型', 'tmsOrderLoadType', 'ltl'],
  ['billing', '计费模式', 'tmsOrderBillingMode', ''],
  ['category', '货物分类', 'tmsOrderCargoCategory', 'general'],
  ['packaging', '包装方式', 'tmsOrderPackaging', 'bulk'],
  ['payment', '付款方式', 'tmsOrderPaymentMethod', 'collect'],
] as const
export type Field = typeof orderFields[number][0]
export type Options = Record<Field | Side | 'units', Choice[]> & { tenant: string; manual: boolean }

export const sides = [{ key: 'shipping', label: '发货' }, { key: 'receiving', label: '收货' }] as const
export const party = () => ({ station: '', customer: undefined as Customer | undefined, contact: '', phone: '', address: '', longitude: '', latitude: '' })
export const cargo = (id: number) => ({ id, name: '', quantity: '', weight: '', volume: '', unit: '', source: null as ContractLine | null })
export const draftOrder = () => ({
  shipping: party(), receiving: party(), lines: [cargo(1)], contract: null as OrderContract | null,
  fields: { delivery: '', mode: '', load: '', billing: '', category: '', packaging: '', payment: '' } as Record<Field, string>,
  allowConsolidation: false, vehicle: '', trucks: '1', low: '', high: '', orderNo: '', freight: '', remark: '',
  departure: { day: '', time: '' }, arrival: { day: '', time: '' },
})
export type Draft = ReturnType<typeof draftOrder>
export function changeContract(form: Draft, contract: OrderContract | null, makeId: () => number) {
  if (contract?.id === form.contract?.id || (contract && contract.customerId !== form.shipping.customer?.id)) return
  const hadImportedLines = form.lines.some(line => line.source)
  form.contract = contract
  form.lines = form.lines.filter(line => !line.source)
  if (!form.lines.length) form.lines = [cargo(makeId())]
  if (hadImportedLines) form.freight = ''
}
export function addContractLines(form: Draft, details: ContractLine[], makeId: () => number) {
  const selected = form.contract
  if (!selected || selected.customerId !== form.shipping.customer?.id) return
  const used = new Set(form.lines.map(line => line.source?.id))
  const additions = details.flatMap(detail => {
    if (detail.contractId !== selected.id || used.has(detail.id)) return []
    used.add(detail.id)
    return [{ ...cargo(makeId()), name: detail.name, unit: detail.unit, quantity: '1', source: detail }]
  })
  if (!additions.length) return
  const placeholder = form.lines.length === 1 && !form.lines[0].name && !form.lines[0].quantity && !form.lines[0].weight && !form.lines[0].volume && !form.lines[0].unit
  form.lines = placeholder ? additions : [...form.lines, ...additions]
}
export function lineFreight(line: Draft['lines'][number]) {
  const price = line.source?.unitPrice
  if (price == null || !/^\d+$/.test(line.quantity)) return null
  // Round each contract line to cents before adding the invoice total.
  const amount = Number((price * Number(line.quantity)).toPrecision(15))
  const [mantissa, exponent = '0'] = String(amount).split('e')
  return Math.round(Number(mantissa + 'e' + (Number(exponent) + 2))) / 100
}
export function contractFreight(lines: Draft['lines']) {
  const linked = lines.filter(line => line.source)
  if (!linked.length) return null
  let cents = 0
  for (const line of linked) {
    const cost = lineFreight(line)
    if (cost === null || !Number.isFinite(cost)) return null
    cents += Math.round(cost * 100)
  }
  return cents / 100
}
export function hasUnpricedCargo(lines: Draft['lines']) {
  return lines.some(line => line.source?.unitPrice === null)
}
export const choice = (list: Choice[], id: string) => list.find(x => x.id === id)?.name || ''
export const stationName = (draft: Draft, data: Options, side: Side) => choice(data[side], draft[side].station)
export function initFields(draft: Draft, data: Options) {
  for (const [key, , , initial] of orderFields) {
    if (initial && choice(data[key], initial)) draft.fields[key] = initial
  }
}
export function setCustomer(person: ReturnType<typeof party>, customer?: Customer) {
  person.customer = customer
  person.contact = customer?.contact || ''
  person.phone = customer?.phone || ''
  person.address = customer?.address || ''
  person.longitude = customer?.longitude || ''
  person.latitude = customer?.latitude || ''
}
export function changeAddress(person:ReturnType<typeof party>, value:string) {
  if (person.address === value) return
  person.address = value
  person.longitude = person.latitude = ''
}
export function cargoTotals(lines: Draft['lines']) {
  const sum = (key: 'quantity' | 'weight' | 'volume', scale: number) =>
    lines.reduce((n, line) => n + Math.round(Number(line[key]) * scale), 0) / scale
  return { quantity: sum('quantity', 1), weight: sum('weight', 100), volume: sum('volume', 1000) }
}
function timestamp(value: Draft['departure']) {
  return value.day && value.time ? value.day + 'T' + value.time + ':00+08:00' : null
}
export function issues(step: number, form: Draft, options: Options, fleet: Vehicle[]) {
  const errors: Record<string, string> = {}
  if (step === 0) {
    const enteringLocations = sides.some(({key}) => form[key].longitude.trim() || form[key].latitude.trim())
    for (const { key, label } of sides) {
      const person = form[key]
      if (!stationName(form, options, key)) errors[key + '-station'] = '请选择' + label + '站点'
      if (!person.contact.trim()) errors[key + '-name'] = '请填写' + label + '联系人'
      if (!/^\+?[0-9]{6,20}$/.test(person.phone.replace(/[\s()（）-]/g, ''))) errors[key + '-phone'] = '请核对联系电话'
      if (!person.address.trim()) errors[key + '-address'] = '请填写详细地址'
      if (!enteringLocations) continue
      for (const axis of ['longitude','latitude'] as const) {
        const max = axis === 'longitude' ? 180 : 90
        if (!person[axis].trim()) {
          errors[key + '-' + axis] = '请补齐' + label + '地' + (axis === 'longitude' ? '经度' : '纬度')
        } else if (!/^-?\d+(?:\.\d+)?$/.test(person[axis].trim()) || Math.abs(Number(person[axis])) > max) {
          errors[key + '-' + axis] = '请填写 ±' + max + ' 范围内的数值'
        }
      }
    }
  }
  if (step === 1) {
    for (const row of form.lines) {
      const key = 'cargo-' + row.id + '-'
      if (!row.name.trim()) errors[key + 'name'] = '请填写货物名称'
      if (!/^\d{1,7}$/.test(row.quantity) || Number(row.quantity) < 1 || Number(row.quantity) > 1000000) errors[key + 'quantity'] = '请输入有效数量'
      if (row.weight && !/^\d{1,8}(\.\d{1,2})?$/.test(row.weight)) errors[key + 'weight'] = '重量最多两位小数'
      if (row.volume && !/^\d{1,8}(\.\d{1,3})?$/.test(row.volume)) errors[key + 'volume'] = '体积最多三位小数'
    }
    for (const [key, label] of orderFields) {
      if (key !== 'payment' && !choice(options[key], form.fields[key])) errors[key] = '请选择' + label
    }
    if (form.fields.load === 'ftl') {
      if (!choice(fleet, form.vehicle)) errors.vehicle = '请选择车型与规格'
      if (!/^([1-9]|10)$/.test(form.trucks)) errors.trucks = '请输入 1 至 10 车'
    }
    if (form.fields.category === 'temperature') {
      for (const key of ['low', 'high'] as const) {
        if (!/^-?\d{1,3}(\.\d{1,2})?$/.test(form[key])) errors[key] = '请输入有效温度'
      }
      if (Number(form.low) > Number(form.high)) errors.high = '上限不能低于下限'
    }
    for (const key of ['departure', 'arrival'] as const) {
      if (Boolean(form[key].day) !== Boolean(form[key].time)) errors[key] = '请同时选择日期和时间'
    }
    const start = timestamp(form.departure), end = timestamp(form.arrival)
    if (start && end && start > end) errors.arrival = '到货时间不能早于发货时间'
  }
  if (step === 2) {
    if (options.manual && !form.orderNo.trim()) errors['order-no'] = '请输入运单号'
    if (!choice(options.payment, form.fields.payment)) errors.payment = '请选择付款方式'
    if (!form.freight && hasUnpricedCargo(form.lines)) errors.freight = '合同单价不完整，请填写运费，免运费请填 0'
    else if (form.freight && !/^\d{1,9}(\.\d{1,2})?$/.test(form.freight)) errors.freight = '金额最多两位小数'
  }
  return errors
}

// Same allowlisted columns and initial pending-load state as Web addOrder/new order.
// The server resolves tenant, numbering, default invoice account and access control.
export function writePayload(form: Draft, options: Options, fleet: Vehicle[]) {
  const { shipping, receiving, fields } = form
  const vehicle = fields.load === 'ftl' ? fleet.find(x => x.id === form.vehicle) : null
  const cold = fields.category === 'temperature'
  const totals = cargoTotals(form.lines)
  const freight = Number(form.freight)
  return {
    order_no: options.manual ? form.orderNo.trim() : '', order_status: 'pending_load',
    origin_station_id: shipping.station, destination_station_id: receiving.station,
    origin_station: stationName(form, options, 'shipping'), destination_station: stationName(form, options, 'receiving'),
    shipping_customer_id: shipping.customer?.id || null, receiving_customer_id: receiving.customer?.id || null,
    ...(shipping.longitude.trim() && shipping.latitude.trim() && receiving.longitude.trim() && receiving.latitude.trim() ? {
      shipping_longitude: Number(shipping.longitude), shipping_latitude: Number(shipping.latitude),
      receiving_longitude: Number(receiving.longitude), receiving_latitude: Number(receiving.latitude),
    } : {}),
    shipping_contact_name: shipping.contact.trim(), shipping_contact_phone: shipping.phone.trim(), shipping_address_detail: shipping.address.trim(),
    receiving_contact_name: receiving.contact.trim(), receiving_contact_phone: receiving.phone.trim(), receiving_address_detail: receiving.address.trim(),
    cargo_items: form.lines.map(line => ({
      cargo_name: line.name.trim(), quantity: Number(line.quantity), unit: line.unit.trim(), package_type: line.unit.trim(),
      weight_kg: line.weight ? Number(line.weight) : null, volume_m3: line.volume ? Number(line.volume) : null,
      ...(line.source && form.contract ? {
        cargo_id: line.source.cargoId, cargo_code: line.source.cargoCode, unit_price: line.source.unitPrice,
        freight: lineFreight(line), source_contract_id: form.contract.id, source_contract_no: form.contract.number,
        source_contract_name: form.contract.name, source_contract_detail_key: line.source.id,
      } : {}),
    })),
    cargo_quantity_total: totals.quantity, cargo_weight_total: totals.weight, cargo_volume_total: totals.volume,
    departure_at: timestamp(form.departure), arrival_at: timestamp(form.arrival),
    delivery_method: fields.delivery, transport_mode: fields.mode, payment_method: fields.payment,
    transport_fee: freight, total_fee: freight, order_remark: form.remark.trim(),
    order_config: {
      load_type: fields.load, billing_mode: fields.billing, billing_unit: '', cargo_category: fields.category, packaging: fields.packaging,
      vehicle_type: vehicle?.category || '', vehicle_length_m: vehicle?.length ?? null,
      vehicle_volume_m3: vehicle?.volume ?? null, vehicle_load_tons: vehicle?.tons ?? null, truck_count: vehicle ? Number(form.trucks) : null,
      temp_min_c: cold ? Number(form.low) : null, temp_max_c: cold ? Number(form.high) : null,
      allow_consolidation: form.allowConsolidation, attachment_urls: [], transport_requirements: [],
      payable: { driver_settlement_method: 'cash', carrier_settlement_method: 'cash' },
    },
  }
}
