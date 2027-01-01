import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section, source } from './page-controls.mjs'

const { readRecordPages } = await core('record-pages.ts')
const { recordOrEmpty: object, readField: field } = await core('api-values.ts')
const path = 'api/finance/expense.ts'
const finance = 'utils/finance/finance.ts'
const api = source(path)
const script = section('api/supabase.ts', 'export class ApiError', 'export function userMessage') +
  section('api/business.ts', 'export function rows(', 'const listRpc') +
  section(finance, 'export function value(', 'export function financeActions(') +
  section(finance, 'export function choices(', 'export function initial(') +
  section(path, 'export function str(', 'export async function expenseTenant(') +
  section(path, 'export async function expenseItems(', 'type ApplicantPage') +
  section(path, 'export async function expenseProjects(', 'export async function expenseAccounts(') +
  api.slice(api.indexOf('async function expenseOwnership('))

// Exercise both the standalone picker and the form loader without an account.
function catalog(t, read, rpc = async () => []) {
  return controls(t, script, 'expenseItems, expenseOptions, expenseProjects, expenseOwnership', {
    read, readRecordPages, object, field, rpc,
    expenseApplicants: async () => [], dictionaryOptions: async () => [], loanChoices: () => [],
  })
}
function item(i) {
  return { id: 'id' + i, item_name: '项目' + i, item_code: 'C', tenant_id: 'T' }
}

test('expense items load past 1,000 records with stable ties, short pages and original filters', async t => {
  for (const [kind, total, cap] of [['loan', 0, 500], ['travel', 1000, 500], ['reimbursement', 1001, 73]]) {
    const offsets = []
    const { expenseOptions } = catalog(t, async (token, table, params) => {
      assert.equal(token, 'session')
      assert.equal(table, 'tms_expense_item')
      assert.deepEqual(params, {
        select: 'id,item_code,item_name,tenant_id', tenant_id: 'eq.T', is_enabled: 'eq.true', is_selectable: 'eq.true',
        ...(kind === 'reimbursement' ? { reimbursement_allowed: 'eq.true' } : {}),
        order: 'sort,item_code,id', offset: Math.min(offsets.length * cap, total), limit: 500,
      })
      offsets.push(params.offset)
      return Array.from({ length: Math.min(cap, total - params.offset) }, (_, i) => item(params.offset + i))
    })
    const result = await expenseOptions('session', 'T', kind)
    assert.equal(offsets.length, Math.ceil(total / cap) + 1)
    assert.deepEqual(result.items, Array.from({ length: total }, (_, i) => ({ id: 'id' + i, name: '项目' + i + ' · C' })))
  }
})

test('invalid choices never shorten the pagination offset or hide a later record', async t => {
  const offsets = []
  const { expenseItems } = catalog(t, async (_, __, { offset }) => {
    offsets.push(offset)
    if (offset === 0) return [{ ...item(1), id: null }, { ...item(2), item_name: '  ' }]
    return offset === 2 ? [{ ...item(3), item_code: null }] : []
  })
  assert.deepEqual(await expenseItems('', 'T', 'loan'), [{ id: 'id3', name: '项目3' }])
  assert.deepEqual(offsets, [0, 2, 3])
})

test('failed, repeated or cross-tenant pages do not publish partial expense choices', async t => {
  for (const [next, expected] of [
    [() => [{ ...item(1), tenant_id: 'other' }], { status: 403 }],
    [() => [item(1), item(1)], { status: 502 }],
    [() => [item(0)], /分页发生变化/],
    [() => { throw new Error('offline') }, /offline/],
  ]) {
    const { expenseItems } = catalog(t, async (_, __, { offset }) => offset === 0 ? [item(0)] : offset === 1 ? next() : [])
    await assert.rejects(expenseItems('', 'T', 'travel'), expected)
  }
})

test('repayment uses loan lines only and a blank tenant cannot start an expense read', async t => {
  const { expenseItems, expenseOptions } = catalog(t, () => assert.fail('unexpected catalog read'))
  await assert.rejects(expenseItems('', ' ', 'travel'), { status: 403 })
  assert.deepEqual(await expenseItems('', 'T', 'repayment'), [])
  assert.deepEqual((await expenseOptions('', 'T', 'repayment')).items, [])
})

test('project refresh and draft setup use the same secure RPC and separate long codes from labels', async t => {
  const code = 'PJ-2026-1234567890123456789'
  const calls = []
  const { expenseProjects, expenseOptions } = catalog(t, async () => [], async (...args) => {
    calls.push(args)
    return [
      { id: 'a', project_name: '运输项目', project_code: ' ' + code + ' ' },
      { id: 'b', tenant_id: 'T', project_name: '仓储', project_code: null },
      { id: 'c', project_name: '周转', project_code: '周转' },
      { id: 'd', project_name: ' ', project_code: 'missing' },
      { id: null, project_name: 'invalid' },
    ]
  })
  const expected = [
    { id: 'a', name: '运输项目', secondaryLabel: code },
    { id: 'b', name: '仓储' }, { id: 'c', name: '周转' },
  ]
  assert.deepEqual(await expenseProjects('session', 'T'), expected)
  assert.deepEqual((await expenseOptions('session', 'T', 'reimbursement')).projects, expected)
  assert.deepEqual(calls, Array(2).fill(['session', 'fms_list_expense_project_options_secure', { p_tenant_id: 'T' }]))
})

test('departments and assignments page independently past 1,000 without losing scope or stable ordering', async t => {
  const offsets = { mdm_organization: [], mdm_employee_assignment: [] }
  const { expenseOwnership } = catalog(t, async (token, table, params) => {
    assert.equal(token, 'session')
    const org = table === 'mdm_organization'
    const cap = org ? 500 : 250
    const total = org ? 1001 : 1002
    assert.deepEqual(params, {
      tenant_id: 'eq.T', limit: 500, offset: Math.min(offsets[table].length * cap, total),
      ...(org ? { status: 'eq.1', order: 'sort,organization_name,id', select: 'id,tenant_id,organization_name,organization_code' }
        : { employee_id: 'eq.E', assignment_status: 'eq.active', order: 'primary_assignment.desc,id',
            select: 'id,tenant_id,employee_id,business_title,position:mdm_position!hr_employee_assignment_position_fkey(position_name)' }),
    })
    offsets[table].push(params.offset)
    return Array.from({ length: Math.min(cap, total - params.offset) }, (_, index) => {
      const i = params.offset + index
      return org
        ? { id: String(i), tenant_id: 'T', organization_name: '部门', organization_code: i ? 'DEP-' + i : ' ' }
        : { id: String(i), tenant_id: 'T', employee_id: 'E', business_title: i ? '' : '主职',
            position: i === 1 ? null : { position_name: '岗位' + i } }
    })
  })
  const { departments, assignments } = await expenseOwnership('session', 'T', 'E')
  assert.deepEqual(offsets.mdm_organization, [0, 500, 1000, 1001])
  assert.deepEqual(offsets.mdm_employee_assignment, [0, 250, 500, 750, 1000, 1002])
  assert.equal(departments.length, 1001)
  assert.deepEqual(departments[0], { id: '0', name: '部门' })
  assert.deepEqual(departments.at(-1), { id: '1000', name: '部门', secondaryLabel: 'DEP-1000' })
  assert.equal(assignments.length, 1002)
  assert.deepEqual(assignments[0], { id: '0', name: '主职' })
  assert.deepEqual(assignments[1], { id: '1', name: '未设置职位名称' })
  assert.deepEqual(assignments.at(-1), { id: '1001', name: '岗位1001' })
})

test('empty scope blocks reads and an unrelated project is not offered', async t => {
  const never = () => assert.fail('unexpected unscoped read')
  const { expenseProjects, expenseOwnership } = catalog(t, never, never)
  await assert.rejects(expenseProjects('', ' '), { status: 403 })
  await assert.rejects(expenseOwnership('', '', 'E'), { status: 403 })
  await assert.rejects(expenseOwnership('', 'T', ' '), { status: 403 })
  const projects = catalog(t, never, async () => [{ id: 'p', tenant_id: 'other', project_name: 'other' }])
  await assert.rejects(projects.expenseProjects('', 'T'), { status: 403 })
})

test('invalid, duplicate, unrelated or failed ownership pages never return a partial form', async t => {
  const row = { id: '1', tenant_id: 'T', employee_id: 'E' }
  for (const [table, next, expected] of [
    ['mdm_organization', () => [{ ...row, tenant_id: 'other' }], { status: 403 }],
    ['mdm_employee_assignment', () => [{ ...row, employee_id: 'other' }], { status: 403 }],
    ['mdm_employee_assignment', () => [{ ...row, id: '' }], { status: 502 }],
    ['mdm_organization', () => [row, row], { status: 502 }],
    ['mdm_employee_assignment', () => [row], /分页发生变化/],
    ['mdm_organization', () => { throw new Error('offline') }, /offline/],
  ]) {
    const { expenseOwnership } = catalog(t, async (_, name, { offset }) =>
      name !== table ? [] : offset === 0 ? [row] : offset === 1 ? next() : [])
    await assert.rejects(expenseOwnership('', 'T', 'E'), expected)
  }
})
