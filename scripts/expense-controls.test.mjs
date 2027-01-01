import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, section, source, vue } from './page-controls.mjs'

const page = 'pages/business/Expense.vue'
const setup = section(page, 'const saving =', 'const { adjustPosition') +
  section(page, 'function confirmBack()', 'onUnload(') +
  section(page, 'function ensureOwner()', 'async function check()') +
  section(page, 'const refreshApplicants =', 'const payees =') +
  section(page, 'function returnToList()')

function expensePage(t) {
  const form = { applicants: [{ id: 'original' }], items: [{ id: 'catalog' }] }
  const data = vue.shallowRef({ tenant: 'tenant', form, action: '', options: null })
  const auth = {
    staff: true, session: { user: { id: 'owner' } }, permits: () => true,
    authenticated: run => run('token'),
  }
  const calls = []
  const requests = []
  const missingAccounts = vue.ref(false)
  const payees = { busy: vue.ref(false), error: vue.ref('') }
  const tools = controls(t, setup, 'refreshApplicants, refreshItems, refreshProjects, save, submit, confirmBack, settleLeave, dirty, locked, saving, leaveOpen, failure, uncertain, returnToList', {
    owner: 'owner', active: true, auth, data, kind: vue.ref('travel'), paying: vue.ref(false), missingAccounts, payees,
    draft: vue.ref({ applicant: 'original', lines: [], recipients: [] }), dueRequired: vue.ref(false),
    expenseApplicants: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    expenseItems: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    expenseProjects: (token, tenant) => {
      assert.equal(tenant, 'tenant')
      return new Promise((resolve, reject) => requests.push({ resolve, reject }))
    },
    check: async () => ({ tenant: 'tenant', target: 'travel', action: '' }),
    expenseOptions: async () => ({ ...form, loans: [] }),
    draftRequest: () => ({}), place: () => '', validate: () => '', from: undefined,
    saveDraft: async () => { calls.push('write'); throw new Error('timeout') },
    returnToModule: url => calls.push(url), ApiError: class extends Error {},
    resolveLeave: undefined,
  })
  return { ...tools, data, auth, requests, calls, missingAccounts, payees }
}

test('an in-flight, failed or empty account lookup cannot start a save', t => {
  const page = expensePage(t)
  page.payees.busy.value = true
  page.submit()
  page.payees.busy.value = false
  page.payees.error.value = 'offline'
  page.submit()
  page.payees.error.value = ''
  page.missingAccounts.value = true
  page.submit()
  assert.equal(page.saving.value, false)
  assert.deepEqual(page.calls, [])
})

test('the last applicant refresh wins while the catalog and the draft stay intact', async t => {
  const page = expensePage(t)
  const first = page.refreshApplicants()
  const second = page.refreshApplicants()
  page.requests[1].resolve([{ id: 'new' }])
  await second
  page.requests[0].resolve([{ id: 'old' }])
  await first
  assert.deepEqual(page.data.value.form, { applicants: [{ id: 'new' }], items: [{ id: 'catalog' }] })
  const failed = page.refreshApplicants()
  page.requests[2].reject(new Error('offline'))
  await assert.rejects(failed, /offline/)
  assert.equal(page.data.value.form.applicants[0].id, 'new')
  assert.equal(page.dirty.value, false)
})

test('a catalog refresh preserves the selected applicant, keeps original items on failure and ignores abandoned requests', async t => {
  const page = expensePage(t)
  const late = page.refreshApplicants()
  const pending = page.refreshItems()
  page.requests[0].resolve([{ id: 'stale' }])
  await late
  page.requests[1].resolve([{ id: 'new' }])
  await pending
  assert.deepEqual(page.data.value.form, { applicants: [{ id: 'original' }], items: [{ id: 'new' }] })
  const fail = page.refreshItems()
  page.requests[2].reject(new Error('offline'))
  await assert.rejects(fail, /offline/)
  assert.equal(page.data.value.form.items[0].id, 'new')
  assert.equal(page.dirty.value, false)
})

test('project refresh updates both pickers without resetting the draft or mixing applicants', async t => {
  const screen = expensePage(t)
  const result = [{ id: 'project', name: '项目名称', secondaryLabel: 'LONG-202612-001' }]
  const request = screen.refreshProjects()
  screen.requests[0].resolve(result)
  await request
  assert.deepEqual(screen.data.value.form.projects, result)
  assert.equal(screen.data.value.form.applicants[0].id, 'original')
  assert.equal(screen.dirty.value, false)
  const late = screen.refreshProjects()
  screen.auth.session.user.id = 'changed'
  screen.requests[1].resolve([])
  await assert.rejects(late)
  assert.deepEqual(screen.data.value.form.projects, result)
  assert.match(source(page), /:reload-projects="refreshProjects"/)
  assert.match(source(page), /field="major-project"[^>]+:reload-options="[^"]*refreshProjects/)
  assert.equal(source(page).match(/\? refreshOwnership : undefined/g)?.length, 2)
  assert.match(source('pages/business/modules/expense/ExpenseLine.vue'), /field="project"[^>]+:reload-options="[^"]*reloadProjects/)
})

test('waybill cost refresh only applies to the same open, authorized tenant', async t => {
  const code = section('pages/settlement/index.vue', 'let itemRequest =', 'onLoad(query')
  const data = vue.shallowRef({ items: [{ id: 'original' }] })
  const tenant = vue.ref('A')
  let dispose, finish
  let grant = true
  const { reloadItems } = controls(t, code, 'reloadItems', {
    data, tenant, onUnload: fn => { dispose = fn },
    right: vue.ref('Add'), kind: vue.ref('expenses'), locked: vue.ref(false),
    check: async () => tenant.value, permitted: () => grant, ApiError: class extends Error {},
    auth: { authenticated: run => run('session') },
    expenseItems: (token, scope, target) => {
      assert.equal(target, 'expenses')
      assert.equal(scope, 'A')
      return new Promise(resolve => { finish = resolve })
    },
  })
  const first = reloadItems()
  await Promise.resolve()
  finish([{ id: 'new' }])
  await first
  const revoked = reloadItems()
  await Promise.resolve()
  grant = false
  finish([{ id: 'revoked' }])
  await assert.rejects(revoked)
  grant = true
  for (const change of [() => { tenant.value = 'B' }, () => dispose()]) {
    tenant.value = 'A'
    const pending = reloadItems()
    await Promise.resolve()
    change()
    finish([{ id: 'stale' }])
    await pending
    assert.deepEqual(data.value.items, [{ id: 'new' }])
  }
})

test('a session or permission change never admits the previous employee list', async t => {
  for (const change of [auth => { auth.session.user.id = 'next' }, auth => { auth.permits = () => false }]) {
    const page = expensePage(t)
    const request = page.refreshApplicants()
    change(page.auth)
    page.requests[0].resolve([{ id: 'late' }])
    await assert.rejects(request)
    assert.equal(page.data.value.form.applicants[0].id, 'original')
  }
})

test('after a request times out, return to the list without a second write or a misleading discard prompt', async t => {
  const page = expensePage(t)
  page.dirty.value = true
  const pending = page.confirmBack()
  assert.equal(page.leaveOpen.value, true)
  page.leaveOpen.value = false
  page.settleLeave(false)
  assert.equal(await pending, false)
  await page.save()
  assert.equal(page.saving.value, false)
  assert.equal(page.locked.value, true)
  assert.match(page.failure.value, /返回列表核对/)
  page.submit()
  await page.save()
  await page.refreshApplicants()
  assert.equal(page.requests.length, 0)
  assert.equal(await page.confirmBack(), true)
  assert.equal(page.leaveOpen.value, false)
  page.returnToList()
  assert.deepEqual(page.calls, ['write', '/pages/business/index?key=travel'])
})

test('draft and payment controls lock together and all three employee pickers can refresh', () => {
  const view = source(page).split('<template>')[1]
  assert.doesNotMatch(view, /:(?:saving|disabled)="saving/)
  assert.match(view, /<BusinessAttachments[^>]+:disabled="locked"/)
  assert.match(view, /<ExpensePayment[^>]+:saving="locked"/)
  assert.match(view, /<ExpenseLine[^>]+:saving="locked"/)
  assert.match(view, /variant="link" @click="returnToList">返回列表核对/)
  assert.match(view, /field="applicant"[^>]+:reload-options="refreshApplicants"/)
  const line = source('pages/business/modules/expense/ExpenseLine.vue')
  for (const key of ['employee', 'traveler']) {
    assert.match(line, new RegExp('field="' + key + '"[^>]+:reload-options="reloadApplicants"'))
  }
})
