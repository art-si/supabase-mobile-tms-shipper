import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section } from './page-controls.mjs'

const { readRecordPages } = await core('record-pages.ts')
const { recordOrEmpty: object } = await core('api-values.ts')
const script = section('api/supabase.ts', 'export class ApiError', 'export function userMessage') +
  section('api/business.ts', 'export function rows(', 'const listRpc') +
  section('api/finance/expense.ts', 'type ApplicantPage', 'export async function expenseOptions')

// Isolated range inputs only. Neither the session nor an RPC client is loaded.
function reader(t) {
  return controls(t, script, 'collectApplicants, expenseApplicants', { readRecordPages, object })
}

function applicant(index) {
  return { id: String(index), tenantId: 'A', employeeName: '员工' + index, employeeNo: 'N' + index,
    organization: { organizationName: '部门' }, extra: 'excluded' }
}

test('inclusive ranges load the last applicant exactly once, including full pages and a short server cap', async t => {
  const { collectApplicants } = reader(t)
  for (const [total, cap] of [[0, 100], [1, 100], [100, 100], [101, 100], [501, 100], [220, 31], [10000, 100]]) {
    const offsets = []
    const result = await collectApplicants('A', async (from, to) => {
      assert.equal(to, from + 99)
      offsets.push(from)
      const length = Math.min(cap, total - from)
      return { records: Array.from({ length }, (_, i) => applicant(from + i)), total }
    })
    assert.deepEqual(offsets, Array.from({ length: Math.max(1, Math.ceil(total / cap)) }, (_, i) => i * cap))
    assert.deepEqual(result.map(item => item.id), Array.from({ length: total }, (_, i) => String(i)))
    if (total) assert.deepEqual(result[0], { id: '0', name: '员工0 · N0', secondaryLabel: '部门' })
  }
})

test('a long organization has its own line without leaving an orphan separator for absent details', async t => {
  const { collectApplicants } = reader(t)
  const org = '集团运输有限公司长名称跨区域事业部'
  const records = [
    { ...applicant(0), organization: { organizationName: ' ' + org + ' ' } },
    { ...applicant(1), organization: null, employeeNo: null },
  ]
  assert.deepEqual(await collectApplicants('A', async () => ({ total: 2, records })), [
    { id: '0', name: '员工0 · N0', secondaryLabel: org },
    { id: '1', name: '员工1' },
  ])
})

test('a changed, stalled or unauthorized page cannot produce a partial list', async t => {
  const { collectApplicants } = reader(t)
  for (const [second, status] of [
    [{ total: 2, records: [] }, 502],
    [{ total: 2, records: [applicant(0)] }, 502],
    [{ total: 2, records: [{ ...applicant(1), tenantId: 'B' }] }, 403],
    [{ total: 2, records: [applicant(1), applicant(2)] }, 502],
    [{ total: 3, records: [applicant(1)] }, 502],
    [{ total: '2', records: [applicant(1)] }, 502],
    [{ total: 2, records: null }, 502]
  ]) {
    const offsets = []
    await assert.rejects(collectApplicants('A', async from => {
      offsets.push(from)
      return from === 0 ? { total: 2, records: [applicant(0)] } : second
    }), { status })
    assert.deepEqual(offsets, [0, 1])
  }
})

test('repeated rows across batches and malformed identifiers are rejected', async t => {
  const { collectApplicants } = reader(t)
  await assert.rejects(collectApplicants('A', async from => ({
    total: 501, records: from === 500 ? [applicant(0)] : Array.from({ length: 100 }, (_, i) => applicant(from + i))
  })), /分页发生变化/)
  for (const item of [{ id: '' }, { employeeName: ' ' }]) {
    await assert.rejects(collectApplicants('A', async () => ({ total: 1, records: [{ ...applicant(0), ...item }] })), { status: 502 })
  }
})

test('an empty tenant cannot start a read and repayment has no staff picker', async t => {
  const { collectApplicants, expenseApplicants } = reader(t)
  await assert.rejects(collectApplicants(' ', () => assert.fail('unexpected read')), { status: 403 })
  assert.deepEqual(await expenseApplicants('', 'A', 'repayment'), [])
})
