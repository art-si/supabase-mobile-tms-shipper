import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section, settled, vue } from './page-controls.mjs'

const { readScalarText: str, readField: field, recordOrEmpty: object } = await core('api-values.ts')
const { formatCnyAmount } = await core('money.ts')
const { isRecordId } = await core('record-id.ts')
const { useOffsetList } = await core('offset-list.ts')
const reports = section('utils/order/business.ts', 'function money(', 'export function extraFacts(')
const detailLinks = section('pages/business/modules/BusinessDetail.vue', 'const links = computed(', 'const primary = computed(')
const orderId = '10000000-0000-4000-8000-000000000001'

function report(t) {
  return controls(t, reports, 'reportFacts, entry', {
    str, field, formatCnyAmount, isRecordId, isReport: () => true, statuses: {}
  })
}

function values(facts) {
  return Object.fromEntries(facts.map(({ label, value }) => [label, value]))
}

test('monthly drilldown clips each edge to the chosen range and preserves the exact search text', t => {
  const { entry } = report(t)
  const filter = { key: 'monthly', start: '2026-11-15', end: '2026-12-28', keyword: '客户 & 01+%/' }
  const month = label => entry(filter, { label }, 0).reportLinks
  for (const [label, start, end] of [['2026-11', '2026-11-15', '2026-11-30'], ['2026-12', '2026-12-01', '2026-12-28']]) {
    const links = month(label)
    assert.equal(links.length, 1)
    assert.equal(links[0].target, 'customerProfit')
    const params = new URLSearchParams(links[0].url.split('?')[1])
    assert.deepEqual(Object.fromEntries(params), { key: 'customerProfit', start, end, keyword: filter.keyword })
  }
  for (const label of ['2026-10', '2027-01', '2026-13']) assert.deepEqual(month(label), [])
  assert.equal(filter.start, '2026-11-15')
  assert.equal(filter.end, '2026-12-28')
})

test('monthly empty periods and empty year totals do not imply pending reconciliation', async t => {
  const { reportFacts } = report(t)
  const query = { key: 'monthly', start: '2025-12-01', end: '2026-01-15', keyword: '客户甲' }
  const pending = { count: 1, reconciled_cost: null, reconciled_profit: null }
  const empty = { ...pending, count: 0 }
  const results = [empty, pending, pending, empty, empty, empty]
  const { fetchBusiness } = controls(t, section('api/business.ts', 'export async function fetchBusiness(', 'export async function fetchDetails('),
    'fetchBusiness', {
      isReport: () => true, workspace: () => ({ path: '/monthly-overview' }), STAFF_PAGE_SIZE: 20,
      object, rows: rows => rows, rpc: async () => ({ total: 0, records: [], summary: results.shift() })
    })
  async function read() {
    const page = await fetchBusiness('', '', query, 0)
    return values(reportFacts('monthly', page.summary, true))
  }
  const first = await read()
  assert.equal(first.核算毛利, undefined)
  assert.equal(first.核算成本, undefined)
  assert.equal(first.年累计毛利, '待核算')
  assert.equal(first.年累计成本, '待核算')
  const second = await read()
  assert.equal(second.核算成本, '待核算')
  assert.equal(second.年累计成本, undefined)
  assert.equal(second.年累计毛利, undefined)
  const none = await read()
  assert.equal(none.统计月份, '0')
  assert.ok(!Object.values(none).includes('待核算'))
})

function reportPage(t, pages) {
  const source = 'pages/business/index.vue'
  const setup = section(source, 'const { records, overview, total', 'function search(') +
    section(source, 'function refreshIfIdle()', 'onShow(() =>')
  const offsets = []
  const page = controls(t, setup, 'refresh, refreshIfIdle, firstLoad, summaryItems, busy, error, moreError, append, records', {
    useOffsetList, STAFF_PAGE_SIZE: 2, isReport: () => true, reportFacts: report(t).reportFacts,
    auth: { staff: true, session: { user: { id: 'test' } }, guard: () => true, permits: () => true,
      loadStaffAccess() {}, authenticated: run => run() },
    key: vue.ref('customerProfit'), queue: vue.ref('pending'), start: vue.ref('2026-01-01'), end: vue.ref('2026-01-31'),
    keyword: vue.ref(''), linkedId: vue.ref(''), orderFilters: vue.ref(), dateError: vue.ref(''),
    selected: vue.ref(), searching: vue.ref(false), report: vue.ref(true), userMessage: error => error.message,
    entry: (_, row) => row, fetchBusiness: (_, uid, query, offset) => {
      offsets.push(offset)
      const result = pages.shift()
      if (result instanceof Error) throw result
      return result
    }
  })
  return { ...page, offsets }
}

test('refreshing a known empty range keeps its summary visible through an inline refresh error', async t => {
  const empty = { records: [], total: 0, summary: { count: 0 } }
  const page = reportPage(t, [empty, new Error('offline')])
  const initial = page.refresh()
  assert.equal(page.firstLoad.value, true)
  await initial
  page.refreshIfIdle()
  assert.ok(page.busy.value)
  assert.equal(page.firstLoad.value, false)
  await settled(page)
  assert.equal(page.error.value, 'offline')
  assert.equal(page.firstLoad.value, false)
  assert.deepEqual(values(page.summaryItems.value), { 客户数: '0' })
})

test('long totals get a full row and the timer leaves failed pagination for explicit retry', async t => {
  const summary = { revenue: 123456789, count: 3 }
  const page = reportPage(t, [
    { records: [{ id: 'a' }, { id: 'b' }], total: 3, summary },
    new Error('offline'), { records: [{ id: 'c' }], total: 3, summary }
  ])
  await page.refresh()
  assert.deepEqual(page.summaryItems.value.map(item => [item.label, !!item.emphasis]), [['营收', true], ['客户数', false]])
  await page.append(true)
  page.refreshIfIdle()
  await page.append(true)
  assert.equal(page.moreError.value, 'offline')
  assert.deepEqual(page.offsets, [0, 2])
  await page.append()
  assert.equal(page.moreError.value, '')
  assert.deepEqual(page.offsets, [0, 2, 2])
  assert.deepEqual(page.records.value.map(row => row.id), ['a', 'b', 'c'])
})

test('risk details keep source, grade basis, participants and estimated loss distinct from actual exposure', t => {
  const { entry, reportFacts } = report(t)
  const row = entry({ key: 'risk' }, {
    risk_type: '破损', exception_source: 'manual', description: '包装破损', risk_level: '低', risk_basis: '默认金额分级',
    plate: '车辆甲', driver: '司机甲', customer: '客户甲', currency: 'CNY', risk_amount: 0, estimated_loss: 150
  }, 0)
  assert.equal(row.title, '破损')
  assert.deepEqual(values(row.facts), {
    风险等级: '低', 风险说明: '包装破损', 事项来源: '人工运输工单', 分级依据: '默认金额分级',
    车牌: '车辆甲', 司机: '司机甲', 客户: '客户甲', 风险金额: formatCnyAmount('0'), 预计损失: formatCnyAmount('150'), 币种: 'CNY'
  })
  const overdue = values(reportFacts('risk', {
    risk_type: '应收逾期', exception_id: '应收逾期:1', occurred: '2026-03-01', currency: 'USD', risk_amount: 12
  }))
  assert.equal(overdue.事项来源, '业务记录')
  assert.equal(overdue.到期日, '2026-03-01')
  assert.equal(overdue.风险金额, 'USD 12.00')
  assert.equal(values(reportFacts('risk', { exception_source: 'receipt' })).事项来源, '回单异常工单')
  assert.equal(values(reportFacts('risk', { risk_type: '延误' })).事项来源, '系统提示')
})

test('tracking keeps zero days, missing terms and masked values distinct without adding row defaults to summaries', t => {
  const { reportFacts } = report(t)
  const days = '约定账期（天）'
  assert.deepEqual(values(reportFacts('tracking', { payment_term_days: 0, risk_level: '高' })), {
    [days]: '0', 风险等级: '高'
  })
  assert.deepEqual(values(reportFacts('tracking', { payment_term_days: null, risk_level: '' })), {
    [days]: '未约定', 风险等级: '未评级'
  })
  assert.deepEqual(values(reportFacts('tracking', { payment_term_days: '***', risk_level: '***' })), {
    [days]: '***', 风险等级: '***'
  })
  assert.deepEqual(values(reportFacts('risk', {
    exception_source: '***', risk_level: null, risk_amount: '***', estimated_loss: null, risk_basis: ''
  })), { 事项来源: '***', 风险等级: '未评级', 风险金额: '***' })
  assert.deepEqual(values(reportFacts('tracking', { count: 0 }, true)), { 应收单数: '0' })
  assert.deepEqual(values(reportFacts('risk', { count: 0 }, true)), { 风险事项: '0' })
})

test('reports never infer orders from accidents, statement identifiers, display numbers or masked fields', t => {
  const { entry } = report(t)
  for (const key of ['risk', 'tracking']) {
    const raw = { risk_type: '车辆事故', statement: 'AR-1', id: orderId, statement_id: orderId, exception_id: orderId }
    for (const order_id of [null, undefined, '***', 'AR-1', orderId + '&key=approval']) {
      assert.deepEqual(entry({ key }, { ...raw, order_id, order_no: 'O-1' }, 0).reportLinks, [])
    }
    assert.deepEqual(entry({ key }, { ...raw, order_id: orderId, order_no: '***' }, 0).reportLinks, [])
  }
})

test('viewing a linked order requires staff, source report access and order access', t => {
  const { entry } = report(t)
  for (const business of ['risk', 'tracking']) {
    const raw = { risk_type: '延误', statement: 'AR-1', order_id: orderId, order_no: 'O-1', plate: '车辆甲', driver: '司机甲' }
    const grants = vue.reactive(new Set([business]))
    const auth = vue.reactive({ staff: true, staffButtons: [], permits: key => grants.has(key) })
    const { links } = controls(t, detailLinks, 'links', {
      props: { business, entry: entry({ key: business }, raw, 0) }, auth,
      frozen: vue.ref(false), failure: vue.ref(''), data: vue.ref(),
      financeActions: () => [], expenseAction: () => '', expensePush: () => false
    })
    assert.deepEqual(links.value, [])
    grants.add('orderQuery')
    assert.deepEqual(links.value, [{
      label: '查看运输订单', url: '/pages/business/index?key=orderQuery&id=' + orderId, viewOnly: true
    }])
    grants.delete(business)
    assert.deepEqual(links.value, [])
    grants.add(business)
    auth.staff = false
    assert.deepEqual(links.value, [])
  }
})
