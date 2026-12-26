import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(process.argv[2] || 'dist/qa-business-mp-weixin')
const config = JSON.parse(readFileSync(resolve(root, 'app.json'), 'utf8'))
const groups = config.subPackages || config.subpackages || []
const pages = [...config.pages, ...groups.flatMap(pkg => pkg.pages.map(page => pkg.root + '/' + page))]
const sizes = new Map()
for (const path of readdirSync(root, { recursive: true })) {
  const stat = statSync(resolve(root, path))
  if (!stat.isFile()) continue
  const name = groups.find(pkg => path.replaceAll('\\', '/').startsWith(pkg.root + '/'))?.root || 'main'
  sizes.set(name, (sizes.get(name) || 0) + stat.size)
}
for (const page of pages) {
  for (const suffix of ['.js', '.wxml', '.json']) {
    assert.ok(existsSync(resolve(root, page + suffix)), 'Missing page asset ' + page + suffix)
  }
  assert.match(readFileSync(resolve(root, page + '.js'), 'utf8'), /\.createPage\(/, page)
}
for (const page of ['business/expense', 'business/index', 'finance/index', 'settlement/index', 'settlement/reimburse']) {
  assert.ok(pages.includes('pages/' + page), 'Missing finance page ' + page)
}
for (const [pkg, count] of sizes) assert.ok(count <= 2 * 1024 * 1024, pkg + ' exceeds 2 MiB: ' + count)
console.log('WeChat page assets verified', pages.length, Object.fromEntries(sizes))
