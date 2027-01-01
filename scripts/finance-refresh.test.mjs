import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section, source, vue } from './page-controls.mjs'
import { cents, decimal } from '../src/utils/finance/settlement.ts'

const { createLatestRequest } = await core('latest-request.ts')
const expense = 'pages/business/Expense.vue'
const reimburse = 'pages/settlement/Reimburse.vue'
const cost = 'pages/settlement/modules/CostForm.vue'
const finance = 'pages/finance/index.vue'

test('refund receipt keeps its required label and does not carry an amount over to a replacement', t => {
  const form = section(finance, '<MobileGlassCard v-if="creating && task.key === \'refund\'">', '</MobileGlassCard>')
  const sourceField = form.match(/<MobileField field="refund-source" label="原收款单" required>([\s\S]*?)<\/MobileField>/)?.[1]
  assert.ok(sourceField)
  assert.match(sourceField, /<RecordPicker v-model="original"/)
  assert.match(sourceField, /original\[0\]\.date/)
  assert.match(sourceField, /original\[0\]\.amountLabel/)
  assert.match(form, /<\/MobileField>\s*<MobileDateField[^>]*field="refund-date"/)
  const draft = vue.ref({ currency: 'CNY', lines: [{ source: '', amount: '' }] })
  const { original } = controls(t, section(finance, 'const original = ref', 'const allocation ='), 'original', {
    draft, value: (row, key) => row[key]
  })
  original.value = [{ id: 'one', row: { currency_code: 'CNY' } }]
  draft.value.lines[0].amount = '5.00'
  original.value = [{ id: 'two', row: { currency_code: 'USD' } }]
  assert.deepEqual(draft.value.lines[0], { source: 'two', amount: '' })
  assert.equal(draft.value.currency, 'USD')
})

test('empty finance choices reuse inline refresh, without clearing a selection or inviting a disabled field to reload', async t => {
  const { useOptionReload } = await core('option-reload.ts')
  const component = 'pages/finance/modules/FinanceChoice.vue'
  const props = vue.reactive({ disabled: false, options: [] })
  const selected = vue.ref('')
  let calls = 0
  const { emptyField, reload, reloading, reloadError } = controls(t, section(component, 'const emptyField ='),
    'emptyField, reload, reloading, reloadError', { props, selected, useOptionReload, reloadOptions: async () => {
      if (++calls === 1) throw Error('offline')
      props.options = [{ id: 'first', name: '首项' }]
    } })
  assert.equal(emptyField.value, true)
  await Promise.all([reload(), reload()])
  assert.equal(calls, 1)
  assert.equal(reloadError.value, true)
  await reload()
  assert.equal(emptyField.value, false)
  assert.equal(reloadError.value || reloading.value, false)
  assert.equal(selected.value, '')
  selected.value = 'first'
  props.options = []
  await reload()
  assert.equal(selected.value, 'first')
  props.disabled = true
  selected.value = ''
  await reload()
  assert.equal(calls, 2)
  assert.ok(source(component).includes(':reload-options="emptyField ? undefined : reloadOptions"'))
})

test('optional finance choices survive a refresh until the user clears an unavailable selection', t => {
  const page = 'pages/finance/modules/FinanceDraft.vue'
  const handlers = controls(t, section(page, 'function selectionHint(', 'function changeMaterial('),
    'selectionHint, changeSource', {
      draft: vue.ref({ currency: 'CNY' }), props: { data: {} },
      lineOptions: () => ({ purposes: [] }), initial: () => '', value: () => '',
    })
  const fields = source(page).match(/<FinanceChoice\b[^>]*\/>/g)
  assert.match(source('pages/finance/modules/FinanceChoice.vue'), /:clearable="!required"/)
  for (const key of ['term', 'project', 'source', 'bank']) {
    const path = key === 'term' ? 'draft.term' : 'line.' + key
    const field = fields.find(tag => tag.includes('="' + path + '"'))
    // Render the real v-if and model listener with a stand-in for the native picker.
    const render = vue.compile(field.replace('<FinanceChoice', '<component :is="picker"'))
    const selected = { [key]: 'old', description: 'keep' }
    const picker = {}
    const draw = (options, disabled = false) => render({
      ...handlers, picker, disabled, bill: true, receivable: true, index: 0, line: selected, draft: selected,
      projects: options, terms: options, paymentMenus: [{ banks: options, sources: options, maximum: '' }],
    }, [])
    assert.equal(draw([{ id: 'old' }]).props.hint, '')
    assert.match(draw([{ id: 'new' }]).props.hint, /重选/)
    assert.equal(draw([], true).props.disabled, true)
    const empty = draw([])
    assert.equal(empty.type, picker)
    assert.match(empty.props.hint, /清除/)
    assert.ok(!empty.props.required)
    assert.equal(selected[key], 'old')
    empty.props['onUpdate:modelValue']('')
    assert.equal(selected[key], '')
    assert.equal(selected.description, 'keep')
    assert.equal(draw([]).type, vue.Comment)
    assert.equal(draw([{ id: 'new' }]).type, picker)
  }
})

test('tracking shows one mixed currency explanation while keeping counts, masked values and single currency amounts', async t => {
  const { readScalarText: str } = await core('api-values.ts')
  const { formatCnyAmount } = await core('money.ts')
  const { reportFacts } = controls(t, section('utils/order/business.ts', 'function money(', 'type ReportLink'),
    'reportFacts', { str, formatCnyAmount })
  const summary = reportFacts('tracking', { currency_count: 2, currency: 'USD', amount: 123, count: 2, oldest_days: 0 }, true)
  assert.deepEqual(summary.map(item => item.value), ['多币种，不合计', '0', '2'])
  const single = reportFacts('tracking', { currency: 'USD', amount: '101.1', overdue_amount: '***' })
  assert.equal(single[0].value, 'USD 101.10')
  assert.equal(single[1].value, '***')
})

test('reimbursement keeps each amount separate from long document numbers, including zero', t => {
  const current = vue.ref({ items: [
    { cost_no_snapshot: 'C'.repeat(28), expense_item_name_snapshot: '过路费', waybill_no_snapshot: 'W'.repeat(30), amount_snapshot: '12.8' },
    { amount_snapshot: '0' }, { amount_snapshot: null },
  ] })
  const { details } = controls(t, section(reimburse, 'const details =', 'const evidence ='), 'details', {
    current, object: row => row, str: value => String(value ?? ''), cents, decimal, formatCnyAmount: value => '¥' + value,
  })
  assert.deepEqual(details.value[0], { title: '过路费', cost: 'C'.repeat(28), waybill: 'W'.repeat(30), amount: '¥12.80' })
  assert.equal(details.value[1].amount, '¥0.00')
  assert.equal(details.value[2].amount, '')
  assert.match(source(reimburse), /class="mobile-amount">\{\{ line.amount \}\}/)
})

test('missing payment accounts block registration but still allow submit, collection and full offsets', t => {
  const action = vue.ref('Pay')
  const funds = { data: vue.shallowRef([]) }
  const { missingFunds } = controls(t, section(reimburse, 'const missingFunds =', 'const label ='), 'missingFunds', { action, funds })
  assert.equal(missingFunds.value, true)
  funds.data.value = [{ id: 'available' }]
  assert.equal(missingFunds.value, false)
  action.value = 'Submit'
  funds.data.value = []
  assert.equal(missingFunds.value, false)
  const kind = vue.ref('loan')
  const sum = vue.ref({ sum: 100, cash: 100 })
  const data = vue.ref({ options: null })
  const { missingAccounts } = controls(t, section(expense, 'const dueRequired =', 'const dateLabel ='), 'missingAccounts', {
    kind, sum, data, accountList: vue.ref([]), payees: { data: vue.ref({ accounts: [] }) },
  })
  assert.equal(missingAccounts.value, true)
  kind.value = 'reimbursement'
  assert.equal(missingAccounts.value, true)
  sum.value.cash = 0
  assert.equal(missingAccounts.value, false)
  data.value.options = { funds: [], payees: [] }
  assert.equal(missingAccounts.value, true)
  kind.value = 'repayment'
  assert.equal(missingAccounts.value, false)
  assert.match(source(reimburse), /:disabled="[^"]*missingFunds" @click="ask"/)
  assert.match(source(expense), /:disabled="[^"]*missingAccounts"[^>]*@click="submit"/)
})

function resource(t) {
  const code = source('composables/useShipper.ts').split('export function usePageResource')[1]
  const reads = []
  const { usePageResource } = controls(t, 'function usePageResource' + code, 'usePageResource', {
    createLatestRequest, shallowRef: vue.shallowRef, userMessage: (_, fallback) => fallback,
  })
  return { reads, state: usePageResource(() => {
    const next = Promise.withResolvers()
    reads.push(next)
    return next.promise
  }, '读取失败') }
}

test('a picker refresh keeps old data on failure, retries, and cannot outlive a reset', async t => {
  const { reads, state } = resource(t)
  const refresh = () => state.refresh(() => true)
  await refresh()
  assert.equal(reads.length, 0)
  const initial = state.load()
  await refresh()
  assert.equal(reads.length, 1)
  reads[0].resolve([])
  await initial
  const failure = refresh()
  reads[1].reject(new Error('unavailable'))
  await assert.rejects(failure, /unavailable/)
  assert.equal(state.error.value, '')
  assert.deepEqual(state.data.value, [])
  const delayed = refresh()
  const retry = refresh()
  reads[3].resolve(['new'])
  await retry
  reads[2].reject(new Error('obsolete'))
  await delayed
  assert.deepEqual(state.data.value, ['new'])
  const late = refresh()
  state.reset()
  reads[4].resolve(['previous'])
  await late
  assert.equal(state.data.value, null)
})

test('changing the waybill, document, owner or applicant during refresh never applies another selection', async t => {
  for (const [file, start, end, fn, name, change] of [
    [cost, 'function reloadCards()', 'const driver =', 'reloadCards', 'cards', s => { s.waybill.value = { id: 'next' } }],
    [cost, 'function reloadCards()', 'const driver =', 'reloadCards', 'cards', s => { s.form.channel = 'other' }],
    [reimburse, 'function refreshFunds()', 'const details =', 'refreshFunds', 'funds', s => { s.current.value = {} }],
    [reimburse, 'function refreshFunds()', 'const details =', 'refreshFunds', 'funds', s => { s.confirm.value = true }],
    [expense, 'function refreshPayees()', 'function retryLoans()', 'refreshPayees', 'payees', s => { s.auth.session.user.id = 'next' }],
    [expense, 'function refreshPayees()', 'function retryLoans()', 'refreshPayees', 'payees', s => { s.draft.value.applicant = 'next' }],
  ]) {
    const { state, reads } = resource(t)
    state.data.value = ['unchanged']
    const inputs = {
      [name]: state, waybill: vue.ref({ id: 'original' }), form: { channel: '油卡' }, props: {}, editPayee: true,
      current: vue.ref({}), tenant: vue.ref('A'), action: vue.ref('Pay'), confirm: vue.ref(false),
      active: true, auth: { session: { user: { id: 'owner' } }, permits: () => true }, owner: 'owner',
      draft: vue.ref({ applicant: 'first' }), kind: vue.ref('loan'), locked: vue.ref(false),
    }
    const model = controls(t, section(file, start, end), fn, inputs)
    const loading = model[fn]()
    assert.equal(reads.length, 1)
    change(inputs)
    reads[0].resolve(['stale'])
    await loading
    assert.deepEqual(state.data.value, ['unchanged'])
  }
})

test('no loans, no payees, missing waybill and no funds have actionable inline states', () => {
  assert.match(source(expense), /!loans.length"[^>]+action-label="刷新借款"/)
  assert.match(source(expense), /!accountList.length"[\s\S]+?variant="link"[^>]+@click="payees.load">刷新收款账户/)
  assert.match(source(expense), /v-if="accountList.length && draft.recipients.length/)
  assert.match(source(cost), /v-if="!waybill"[^>]*>请先选择关联运单。/)
  assert.match(source(cost), /v-else-if="cards.data.value\?\.length"[^>]+:reload-options="reloadCards"/)
  assert.match(source(reimburse), /v-else-if="funds.data.value\?\.length"[^>]+:reload-options="refreshFunds"/)
})

test('empty writeoff refresh coalesces clicks, recovers from failure and preserves the draft', async t => {
  const data = vue.shallowRef({ matches: { source: [] }, tenant: 'A', doc: {} })
  const draft = vue.ref({ date: '2026-12-11', note: 'keep' })
  const reads = []
  const model = controls(t, section(finance, 'let refreshVersion =', 'const source = computed'),
    'refreshMatches, matchError, refreshingMatches', {
      draft, data, locked: vue.ref(false), open: vue.ref(false), provide() {}, key: 'receipt',
      auth: { authenticated: run => run('session') }, context: async () => ({ doc: {}, tenant: 'A' }),
      guard() {}, userMessage: (_, text) => text, matchesFor: () => {
        const next = Promise.withResolvers()
        reads.push(next)
        return next.promise
      },
    })
  const first = model.refreshMatches()
  await model.refreshMatches()
  assert.equal(reads.length, 1)
  reads[0].reject(new Error('unavailable'))
  await first
  assert.match(model.matchError.value, /未更新/)
  assert.equal(model.refreshingMatches.value, false)
  const retry = model.refreshMatches()
  await Promise.resolve()
  reads[1].resolve({ source: [{ id: 'fresh' }] })
  await retry
  assert.equal(model.matchError.value, '')
  assert.equal(data.value.matches.source[0].id, 'fresh')
  assert.equal(draft.value.note, 'keep')
})
