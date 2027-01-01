import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section, settled, source, vue } from './page-controls.mjs'

const { useOffsetList } = await core('offset-list.ts')
const inbox = 'stores/inbox.ts'
const inboxSetup = section(inbox, 'export function messageKey(', 'export const useInboxStore') +
  section(inbox, '  const { auth, readMessage, shipmentOwner }', '  return { owner, data,')

// Use the store's own request generations, message keys and read handlers.
function messages(t, staff, pages, readMessage) {
  const requests = [], marked = []
  const shipmentOwner = vue.ref('first')
  let now = 1
  function read(_, unreadOnly, cursor) {
    requests.push([unreadOnly, cursor])
    const next = pages.shift()
    if (next instanceof Error) throw next
    return next
  }
  const state = controls(t, inboxSetup, `
    data, cursor, unread, moreError, refresh, append, acknowledge, filter, messageKey`, {
    shallowRef: vue.shallowRef,
    useShipper: () => ({ shipmentOwner, auth: { staff, authenticated: run => run() }, readMessage }),
    customerInboxPage: read, staffInboxPage: read, statusAppearance: () => ({ label: '运输中' }),
    readStaffMessage: (_, item) => marked.push(item.id), Date: { now: () => now },
    ApiError: class extends Error {}, userMessage: (_, fallback) => fallback,
  })
  return { ...state, shipmentOwner, requests, marked, expire: () => { now += 31_000 } }
}

const row = (id, createdAt = id, category = 'notice') => ({ id, createdAt, category, isRead: false })
const page = (items, unread, nextCursor = null) => ({ items, unread, nextCursor })

test('staff notifications keep their category, read state and cursor across overlaps and retries', async t => {
  const cursor = { id: 'b', createdAt: '2' }
  const first = row('a', '3')
  const list = messages(t, true, [
    page([first, first, row('b', '2', 'todo')], 2, cursor),
    new Error('offline'),
    page([first, row('c', '1'), row('c', '1')], 1),
  ])
  await list.refresh()
  assert.deepEqual(list.data.value.map(list.messageKey), ['notice:a', 'todo:b'])
  await list.acknowledge(list.data.value[1])
  await list.acknowledge(list.data.value[0])
  assert.deepEqual(list.marked, ['a'])
  assert.equal(list.unread.value, 1)
  const previous = list.data.value
  await list.append()
  assert.ok(list.moreError.value)
  assert.equal(list.data.value, previous)
  assert.equal(list.cursor.value, cursor)
  await list.append()
  assert.equal(list.moreError.value, '')
  assert.deepEqual(list.requests, [[false, null], [false, cursor], [false, cursor]])
  assert.deepEqual(list.data.value.map(list.messageKey), ['notice:a', 'todo:b', 'notice:c'])
  assert.equal(list.data.value[0].isRead, true)
  assert.equal(list.cursor.value, null)
})

test('a customer update moves from the tail to the head and an older read cannot acknowledge it', async t => {
  const sent = []
  const read = Promise.withResolvers()
  const end = { id: 'f', createdAt: '1' }
  const list = messages(t, false, [
    page([row('a', '6'), row('b', '5'), row('c', '4')], 7, { id: 'c', createdAt: '4' }),
    page([row('d', '3'), row('e', '2'), row('f', '1')], 7, end),
    page([row('d', '7'), row('a', '6'), row('b', '5')], 7, { id: 'b', createdAt: '5' }),
    page([row('g', '0')], 7),
  ], (...args) => { sent.push(args); return read.promise })
  await list.refresh()
  await list.append()
  const marking = list.acknowledge(list.data.value[3])
  list.expire()
  await list.refresh()
  assert.deepEqual(list.data.value.map(list.messageKey), ['d:7', 'a:6', 'b:5', 'c:4', 'e:2', 'f:1'])
  assert.equal(list.cursor.value, end)
  read.resolve(true)
  await marking
  assert.deepEqual(sent, [['d', '3']])
  assert.equal(list.data.value[0].isRead, false)
  assert.equal(list.unread.value, 7)
  await list.append()
  assert.deepEqual(list.requests.at(-1), [false, end])
  assert.equal(list.data.value.at(-1).id, 'g')
})

test('the unread list removes the opened notification and ignores a previous account’s late append', async t => {
  const next = Promise.withResolvers()
  const list = messages(t, true, [
    page([row('a'), row('b')], 3, { id: 'b', createdAt: 'b' }), next.promise,
    page([row('c')], 1),
  ])
  list.filter(true)
  await list.refresh()
  await list.acknowledge(list.data.value[0])
  assert.deepEqual(list.data.value.map(list.messageKey), ['notice:b'])
  assert.equal(list.unread.value, 2)
  const pending = list.append()
  list.shipmentOwner.value = 'second'
  await list.refresh()
  next.resolve(page([row('z')], 8))
  await pending
  assert.deepEqual(list.data.value.map(list.messageKey), ['notice:c'])
  assert.equal(list.unread.value, 1)
})

const workbench = 'components/business/order/TmsDispatchWorkbench/index.vue'
function orders(t, rows) {
  const requests = [], visits = []
  const auth = { permits: () => true, loadStaffAccess() {}, authenticated: read => read() }
  const state = controls(t, section(workbench, 'const mode =', 'defineExpose('),
    'records, busy, error, load, append, open, search', {
      auth, props: { initialMode: 'loaded' }, STAFF_PAGE_SIZE: 20, useOffsetList,
      fetchWorkbench(_, mode, offset, filters) {
        requests.push([mode, offset, filters])
        if (rows.offline) throw new Error('offline')
        return { records: rows.slice(offset, offset + 20), total: rows.length }
      },
      uni: { navigateTo: ({ url }) => visits.push(url) }, userMessage: (_, fallback) => fallback,
    })
  return { ...state, requests, visits }
}

test('workbench retry rechecks all 45 visible waybills without publishing a short first page', async t => {
  const rows = Array.from({ length: 45 }, (_, index) => ({ id: String(index) }))
  const list = orders(t, rows)
  list.search('  2026  ')
  await settled(list)
  await list.append()
  await list.append()
  const before = list.records.value
  list.open(before.at(-1))
  assert.deepEqual(list.visits, ['/pages/order/Dispatch?mode=loaded&id=44'])
  rows.offline = true
  await list.load()
  assert.ok(list.error.value)
  assert.equal(list.records.value, before)
  rows.offline = false
  rows[44] = { id: '44', updated: true }
  const counts = []
  t.after(vue.watch(list.records, value => counts.push(value.length), { flush: 'sync' }))
  assert.match(source(workbench), /<MobileLoadError[^>]+@retry="load\(true\)"/)
  await list.load(true)
  assert.equal(list.error.value, '')
  assert.deepEqual(counts, [45])
  assert.equal(list.records.value.at(-1).updated, true)
  assert.deepEqual(list.requests.map(([, offset]) => offset), [0, 20, 40, 0, 0, 20, 40])
  assert.ok(list.requests.every(([mode, , filters]) => mode === 'loaded' && filters.cargo_keyword === '2026'))
})

test('workbench initial, appended and resumed pages keep one row per waybill ID', async t => {
  const rows = Array.from({ length: 45 }, (_, index) => ({ id: String(index) }))
  rows[1] = { id: '0', updated: true }
  rows[20] = { id: '19', updated: true }
  const list = orders(t, rows)
  await list.load()
  await list.append()
  await list.append()
  for (const returning of [false, true]) {
    if (returning) await list.load(true)
    assert.deepEqual(list.records.value.map(item => item.id), [...new Set(rows.map(item => item.id))])
    assert.deepEqual(list.records.value.filter(item => item.updated).map(item => item.id), ['0', '19'])
  }
})
