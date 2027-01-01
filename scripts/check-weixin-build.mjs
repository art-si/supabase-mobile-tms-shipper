import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveMobileProRoot } from 'supabase-mobile-pro/scripts/consumer.mjs'

const output = process.argv.slice(2).find(arg => !arg.startsWith('--'))
const root = resolve(output || process.env.UNI_OUTPUT_DIR || 'dist/qa-business-mp-weixin')
const app = resolve(import.meta.dirname, '..')
const pro = resolveMobileProRoot(app)
const { verifyWeixinBuild } = await import(pathToFileURL(resolve(pro, 'scripts/mobile-weixin-audit.mjs')).href)
const { files, pages, packages } = verifyWeixinBuild(app, root)
assert.ok(!pages.some(page => page.toLowerCase() === 'pages/finance/setup'), 'Retired test-only page still present')
const login = files.get('_mobile-core/components/MobileLogin.wxml').toString()
assert.match(login, /open-type="getPhoneNumber"/)
assert.match(login, /bindgetphonenumber=/)
const service = files.get('api/supabase.js').toString()
for (const endpoint of ['mobile-wechat-auth', 'login-with-phone']) {
  assert.ok(service.includes('/functions/v1/' + endpoint), 'Missing ' + endpoint)
}
if (process.argv.includes('--live')) {
  const project = JSON.parse(readFileSync(resolve(root, 'project.config.json'), 'utf8'))
  const target = JSON.parse(readFileSync(new URL('../src/manifest.json', import.meta.url), 'utf8'))['mp-weixin']
  const backend = new URL(JSON.parse(readFileSync(new URL('../.mcp.json', import.meta.url), 'utf8')).mcpServers.supabase.url).searchParams.get('project_ref')
  assert.ok(backend && service.includes('https://' + backend + '.supabase.co'), 'Unexpected API host')
  assert.ok(project.appid && target.appid === project.appid && project.appid !== 'touristappid', 'Unexpected AppID')
  assert.ok(project.setting?.urlCheck !== false, 'Domain checks must be enabled')
  const flag = await import(pathToFileURL(resolve(root, '_mobile-core/wechat-phone-login.js')).href)
  assert.equal(flag.isWechatPhoneLoginEnabled ?? flag.default?.isWechatPhoneLoginEnabled, true, 'WeChat phone disabled')
}
for (const [path, bytes] of files) {
  assert.ok(!/(^|[\\/])(?:demo[\\/]|demo\.js$)/i.test(path), 'Retired assets in ' + path)
  if (/\.(?:js|wxml|json)$/.test(path)) {
    const body = bytes.toString()
    assert.ok(!/进入演示|演示模式|退出演示|tms-shipper-demo|模拟付款|模拟收款|测试客户|TEST-FMS-0001|VITE_ENABLE_DEMO/.test(body), 'Unexpected test entry in ' + path)
    if (process.argv.includes('--live')) assert.ok(!body.includes('qa-logistics.invalid'), 'Test URL in ' + path)
  }
}
for (const page of pages) assert.match(files.get(page + '.js').toString(), /\.createPage\(/, page)
for (const page of [
  'message/RenewCertificate', 'mine/Master', 'mine/MasterRecord', 'order/StaffCreate', 'order/Dispatch',
  'business/Expense', 'business/index', 'finance/index', 'settlement/index', 'settlement/Reimburse',
]) {
  assert.ok(pages.includes('pages/' + page), 'Missing mobile page ' + page)
}
console.log('WeChat page assets verified', pages.length, packages)
