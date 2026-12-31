import assert from 'node:assert/strict'
import test from 'node:test'
import { workspace } from '../src/utils/workspace.ts'
import { controls, core, section, settled, vue } from './page-controls.mjs'

const { useOffsetList } = await core('offset-list.ts')
const script = section('utils/records/master-data.ts', 'export const masterNames', 'export function valueText') +
  section('pages/mine/Master.vue', 'const kind =')

function mount(t) {
  const rows = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }))
  const requests = []
  const hooks = {}
  const auth = vue.reactive({
    staff: true, session: { user: { id: 'first' } }, guard: () => true,
    permits: () => true, loadStaffAccess: () => {}, authenticated: read => read()
  })
  const list = controls(t, script, 'records, overview, error, busy, append, searchText, keyword, search, open', {
    useOffsetList, workspace, auth, STAFF_PAGE_SIZE: 2,
    getCurrentPages: () => [1, 2], userMessage: (_, message) => message,
    onLoad: load => load({ key: 'cargo' }), onShow: show => { hooks.show = show },
    watchMobilePageQuery: (url, change) => { hooks.url = url; hooks.change = change },
    uni: { navigateTo: ({ url }) => { hooks.detail = url } },
    listMaster: (_, kind, term, from) => {
      requests.push([kind, term, from])
      return { records: rows.slice(from, from + 2), total: rows.length }
    }
  })
  return { ...list, auth, rows, hooks, requests }
}

test('return keeps filtered rows mounted until all loaded pages have been rechecked', async t => {
  const list = mount(t)
  list.search('  a  ')
  await settled(list)
  await list.append()
  list.open('c')
  assert.equal(list.hooks.detail, '/pages/mine/MasterRecord?key=cargo&id=c')
  const before = list.records.value
  list.rows[2] = { id: 'c', updated: true }
  const snapshots = []
  t.after(vue.watch(list.records, rows => snapshots.push(rows), { flush: 'sync' }))
  const returning = list.hooks.show()
  assert.equal(list.records.value, before)
  await returning
  assert.deepEqual(snapshots, [list.rows.slice(0, 4)])
  await list.append()
  assert.deepEqual(list.requests, [0, 2, 0, 2, 4].map(from => ['cargo', 'a', from]))
})

test('a new kind or account clears the old search and starts at the first page', async t => {
  const list = mount(t)
  assert.equal(list.hooks.url, '/pages/mine/Master')
  list.search('a')
  await settled(list)
  await list.append()
  list.hooks.change({ key: 'address' })
  assert.deepEqual(list.records.value, [])
  await settled(list)
  assert.deepEqual(list.requests.at(-1), ['address', '', 0])
  list.searchText.value = 'b'
  list.search('b')
  await settled(list)
  list.auth.session.user.id = 'second'
  assert.equal(list.keyword.value, '')
  assert.equal(list.searchText.value, '')
  assert.deepEqual(list.records.value, [])
  await list.hooks.show()
  assert.deepEqual(list.requests.at(-1), ['address', '', 0])
})

test('revoked access and failed access checks remove previously visible data', async t => {
  for (const failure of [false, true]) {
    const list = mount(t)
    await list.hooks.show()
    assert.equal(list.records.value.length, 2)
    list.auth.loadStaffAccess = () => {
      if (failure) throw new Error('unavailable')
      list.auth.permits = () => false
    }
    await list.hooks.show()
    assert.deepEqual(list.records.value, [])
    assert.equal(list.requests.length, 1)
    if (failure) assert.ok(list.error.value)
    else assert.equal(list.overview.value.denied, true)
  }
})
