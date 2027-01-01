import { existsSync, readFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compileFunction } from 'node:vm'
import { resolveMobileProRoot } from 'supabase-mobile-pro/scripts/consumer.mjs'

const root = resolveMobileProRoot(resolve(import.meta.dirname, '..'))
const pro = path => pathToFileURL(resolve(root, path)).href
const index = 'scripts/mobile-core-source.mjs'
// A standalone checkout can still pin Pro's flat source tree.
const files = existsSync(resolve(root, index)) ? (await import(pro(index))).mobileCoreFiles() : undefined
export const coreUrl = name => pro('packages/mobile-core/src/' + (files ? files.get(name) : name))
export const core = name => import(coreUrl(name))
export const vue = createRequire(pro('package.json'))('vue')

export function source(path) {
  return readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
}

// Exercise the actual setup handlers without mounting native components or opening a session.
export function section(path, start, end = '</script>') {
  const text = source(path)
  const first = text.indexOf(start)
  const last = text.indexOf(end, first + start.length)
  if (first < 0 || last < 0) throw new Error(`Missing ${start} … ${end} in ${path}`)
  return text.slice(first, last).replace(/^export /gm, '')
}

export function controls(t, code, fields, inputs) {
  const { ref, computed, watch, onScopeDispose } = vue
  const bindings = { ref, computed, watch, onScopeDispose, ...inputs }
  const setup = compileFunction(stripTypeScriptTypes(code, { mode: 'transform' }) +
    '\nreturn { ' + fields + ' }', Object.keys(bindings))
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  return scope.run(() => setup(...Object.values(bindings)))
}

export function settled({ busy }) {
  if (!busy.value) return
  return new Promise(resolve => {
    const stop = vue.watch(busy, active => { if (!active) { stop(); resolve() } })
  })
}
