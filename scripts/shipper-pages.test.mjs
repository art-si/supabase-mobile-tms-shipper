import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'

const source = readFileSync(new URL('../src/api/shipper.ts', import.meta.url), 'utf8')
const code = stripTypeScriptTypes(source).replace("import { request } from './supabase'",
  'const request = async (_, data, response) => response')
const { fetchOrders, fetchStatementsPage } = await import('data:text/javascript,' + encodeURIComponent(code))

for (const [name, fetch, stamp] of [
  ['orders', (response, cursor) => fetchOrders(response, { cursor }), { createdAt: '2026-12-01T00:00:00Z' }],
  ['statements', fetchStatementsPage, { periodEnd: null }]
]) {
  test(name + ' keeps a valid empty result distinct from a malformed success', async () => {
    const empty = { items: [], nextCursor: null }
    assert.deepEqual(await fetch(empty, null), empty)
    for (const response of [null, {}, { items: {} }, { items: [] }, { ...empty, items: [null] },
      { ...empty, items: [{ id: ' ' }] }, { ...empty, nextCursor: { ...stamp, id: 'a' } }]) {
      await assert.rejects(fetch(response, null), /Invalid/)
    }
  })

  test(name + ' validates the next cursor before replacing rows on append', async () => {
    const nextCursor = { id: 'a', ...stamp }
    const page = { items: [{ id: 'a' }], nextCursor }
    assert.deepEqual(await fetch(page, null), page)
    await assert.rejects(fetch(page, nextCursor), /cursor/)
    await assert.rejects(fetch({ ...page, nextCursor: { id: 'b' } }, nextCursor), /cursor/)
    assert.deepEqual(await fetch({ items: [], nextCursor: null }, nextCursor), { items: [], nextCursor: null })
  })
}
