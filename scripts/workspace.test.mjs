import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { orderMetrics } from '../src/utils/orders.ts'

async function workspace(env = {}, hostname = 'localhost') {
  const source = readFileSync(new URL('../src/utils/workspace.ts', import.meta.url), 'utf8')
  const code = stripTypeScriptTypes(source)
    .replaceAll('import.meta.env', JSON.stringify(env))
    .replaceAll('window.location.hostname', JSON.stringify(hostname))
  return import('data:text/javascript,' + encodeURIComponent(code))
}

test('order entry requires its own configured first-party origin', async () => {
  const demo = await workspace({ VITE_TMS_DEMO_WEB_URL: 'https://web.example.test/demo/' })
  assert.equal(demo.mobileOrderUrl(), '')
  assert.equal(demo.workspaceUrl('/tms/a'), '')
  assert.equal(demo.workspaceUrl('/tms/a', { query: 'A&B' }, true), 'https://web.example.test/demo/#/tms/a?query=A%26B')
  assert.equal(demo.workspaceUrl('//other', undefined, true), '')
  const mobile = await workspace({ VITE_TMS_MOBILE_URL: 'https://mobile.example.test/app/' })
  assert.equal(mobile.mobileOrderUrl(), 'https://mobile.example.test/app/?fromShipper=1')
  for (const url of ['http://localhost:4200', 'https://name@example.test', 'https://a.test:70000', 'https://a.test/?next=x']) {
    assert.equal((await workspace({ VITE_TMS_MOBILE_URL: url })).mobileOrderUrl(), '')
  }
  const local = { DEV: true, VITE_TMS_MOBILE_URL: 'http://localhost:4200' }
  assert.equal((await workspace(local)).mobileOrderUrl(), 'http://localhost:4200/?fromShipper=1')
  assert.equal((await workspace(local, 'other.test')).mobileOrderUrl(), '')
})

test('dashboard distinguishes missing and invalid figures from an explicit zero', () => {
  const items = orderMetrics({ pending: 0, signed: -1 })
  assert.deepEqual(items.map(row => row.value), [0, '—', '—'])
  assert.deepEqual(items.map(row => row.unit), ['单', '', ''])
})

test('staff access rejects disabled or malformed rows and keeps only the workflow platform entry', async () => {
  const menus = {
    tms: [null, { type: 'menu', name: 'Orders' }, { type: 'directory', name: 'Hidden' },
      { type: 'menu', name: 'Closed', meta: { isEnable: true, is_enable: 0 } }],
    fms: { type: 'menu', name: 'Invalid' },
    platform: [{ type: 'menu', name: 'WorkflowWorkbench' }, { type: 'menu', name: 'Users' }]
  }
  const buttons = [null, { type: 'button', name: 'Legacy' },
    { type: 'button', name: 'Blocked', meta: { isEnable: false } },
    { type: 'button', name: 'Blocked', meta: { is_enable: 'false' } },
    { type: 'button', name: 'Bad', meta: { authMark: 8 } },
    { type: 'button', meta: { authMark: 'Orders:View', isEnable: 1 } }]
  const source = readFileSync(new URL('../src/api/staff.ts', import.meta.url), 'utf8')
  const code = stripTypeScriptTypes(source)
    .replace('@mobile-core/permission-metadata', new URL('../src/_mobile-core/permission-metadata.ts', import.meta.url).href)
    .replace("import { request } from './supabase'",
      `const request = path => path.includes('button') ? ${JSON.stringify(buttons)} : ${JSON.stringify(menus)}`)
  const staff = await import('data:text/javascript,' + encodeURIComponent(code))
  assert.deepEqual(await staff.fetchStaffMenus('token'), ['Orders', 'WorkflowWorkbench'])
  assert.deepEqual(await staff.fetchStaffButtons('token'), ['Legacy', 'Orders:View'])
})
