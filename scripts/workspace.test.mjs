import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { orderMetrics } from '../src/utils/orders.ts'

async function workspace() {
  const source = readFileSync(new URL('../src/utils/workspace.ts', import.meta.url), 'utf8')
  return import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)))
}

test('all staff menu destinations stay in registered mobile pages', async () => {
  const { WORKSPACES, staffWorkspaceUrl, customerWorkspaceUrl, MASTER_DATA } = await workspace()
  const pages = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''))
  const paths = [...pages.pages.map(p => '/' + p.path), ...pages.subPackages.flatMap(pkg => pkg.pages.map(p => '/' + pkg.root + '/' + p.path))]
  for (const key of Object.keys(WORKSPACES)) assert.ok(paths.includes(staffWorkspaceUrl(key).split('?')[0]), key)
  for (const key of MASTER_DATA) assert.equal(staffWorkspaceUrl(key), '/pages/mine/Master?key=' + key)
  assert.equal(staffWorkspaceUrl('open'), '/pages/order/StaffCreate')
  assert.equal(staffWorkspaceUrl('loaded'), '/pages/order/index?mode=loaded')
  assert.equal(customerWorkspaceUrl('cargo'), '/pages/mine/Saved?kind=cargo')
  assert.equal(customerWorkspaceUrl('driver'), '')
  assert.equal(customerWorkspaceUrl('driverSettlement'), '')
  assert.ok(!paths.includes('/pages/finance/setup'))
  for (const key of ['qaCustomer', 'qaOpening']) assert.equal(Object.hasOwn(WORKSPACES, key), false)
})

test('dashboard distinguishes missing and invalid figures from an explicit zero', () => {
  const items = orderMetrics({ pending: 0, signed: -1 })
  assert.deepEqual(items.map(row => row.value), [0, '—', '—'])
  assert.deepEqual(items.map(row => row.unit), ['单', '', ''])
})
