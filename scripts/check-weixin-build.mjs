import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveMobileProRoot } from 'supabase-mobile-pro/scripts/consumer.mjs'

const root = resolve(process.argv[2] || 'dist/qa-business-mp-weixin')
const config = JSON.parse(readFileSync(resolve(root, 'app.json'), 'utf8'))
const groups = config.subPackages || config.subpackages || []
const pages = [...config.pages, ...groups.flatMap(pkg => pkg.pages.map(page => pkg.root.replace(/\/$/, '') + '/' + page))]
const app = resolve(import.meta.dirname, '..')
const pro = resolveMobileProRoot(app)
const { readMobilePages } = await import(pathToFileURL(resolve(pro, 'scripts/mobile-pages.mjs')).href)
const declared = readMobilePages(resolve(app, 'src')).map(page => page.route)
assert.deepEqual([...pages].sort(), declared.sort(), 'Compiled page names must match the source paths and casing')
assert.ok(!pages.some(page => page.toLowerCase() === 'pages/finance/setup'), 'Retired test-only page still present')
const login = readFileSync(resolve(root, '_mobile-core/components/MobileLogin.wxml'), 'utf8')
assert.match(login, /open-type="getPhoneNumber"/)
assert.match(login, /bindgetphonenumber=/)
const service = readFileSync(resolve(root, 'api/supabase.js'), 'utf8')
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
const sizes = new Map()
for (const path of readdirSync(root, { recursive: true })) {
  const stat = statSync(resolve(root, path))
  if (!stat.isFile()) continue
  assert.ok(!/(^|[\\/])(?:demo[\\/]|demo\.js$)/i.test(path), 'Retired assets in ' + path)
  if (/\.(?:js|wxml|json)$/.test(path)) {
    const body = readFileSync(resolve(root, path), 'utf8')
    assert.ok(!/进入演示|演示模式|退出演示|tms-shipper-demo|模拟付款|模拟收款|测试客户|TEST-FMS-0001|VITE_ENABLE_DEMO/.test(body), 'Unexpected test entry in ' + path)
    if (process.argv.includes('--live')) assert.ok(!body.includes('qa-logistics.invalid'), 'Test URL in ' + path)
  }
  const name = groups.find(pkg => path.replaceAll('\\', '/').startsWith(pkg.root + '/'))?.root || 'main'
  sizes.set(name, (sizes.get(name) || 0) + stat.size)
}
for (const page of pages) {
  for (const suffix of ['.js', '.wxml', '.json']) {
    assert.ok(existsSync(resolve(root, page + suffix)), 'Missing page asset ' + page + suffix)
  }
  assert.match(readFileSync(resolve(root, page + '.js'), 'utf8'), /\.createPage\(/, page)
}
for (const page of [
  'message/RenewCertificate', 'mine/Master', 'mine/MasterRecord', 'order/StaffCreate', 'order/Dispatch',
  'business/Expense', 'business/index', 'finance/index', 'settlement/index', 'settlement/Reimburse',
]) {
  assert.ok(pages.includes('pages/' + page), 'Missing mobile page ' + page)
}
for (const [pkg, count] of sizes) assert.ok(count <= 2 * 1024 * 1024, pkg + ' exceeds 2 MiB: ' + count)
console.log('WeChat page assets verified', pages.length, Object.fromEntries(sizes))
