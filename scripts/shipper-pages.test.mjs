import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOrderPage, validateStatementPage } from '../src/api/shipper/shipper-page.ts'

for (const [name, validate, stamp] of [
  ['orders', validateOrderPage, { createdAt: '2026-12-01T00:00:00Z' }],
  ['statements', validateStatementPage, { periodEnd: null }]
]) {
  test(name + ' keeps a valid empty result distinct from a malformed success', () => {
    const empty = { items: [], nextCursor: null }
    assert.deepEqual(validate(empty, null), empty)
    for (const response of [null, {}, { items: {} }, { items: [] }, { ...empty, items: [null] },
      { ...empty, items: [{ id: ' ' }] }, { ...empty, nextCursor: { ...stamp, id: 'a' } }]) {
      assert.throws(() => validate(response, null), /Invalid/)
    }
  })

  test(name + ' validates the next cursor before replacing rows on append', () => {
    const nextCursor = { id: 'a', ...stamp }
    const page = { items: [{ id: 'a' }], nextCursor }
    assert.deepEqual(validate(page, null), page)
    assert.throws(() => validate(page, nextCursor), /cursor/)
    assert.throws(() => validate({ ...page, nextCursor: { id: 'b' } }, nextCursor), /cursor/)
    assert.deepEqual(validate({ items: [], nextCursor: null }, nextCursor), { items: [], nextCursor: null })
  })
}
