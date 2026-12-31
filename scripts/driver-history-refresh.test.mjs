import assert from 'node:assert/strict'
import test from 'node:test'
import { workspace } from '../src/utils/workspace.ts'
import { controls, core, section, settled, vue } from './page-controls.mjs'

const { useOffsetList } = await core('offset-list.ts')
const settlement = 'pages/mine/DriverSettlement.vue'
const history = 'pages/business/modules/transport/DriverHistory.vue'
const query = workspace('driverQuery')

// Only the permission selector and list controls run here. No session or transport.
function grants(t) {
  const script = section('stores/auth.ts', 'function permitsWorkspace', 'export const useAuthStore') +
    section('stores/auth.ts', 'function permits(key:', 'const hasBusiness')
  const staffButtons = vue.ref([query.permission, 'FinanceWaybillCost:View', 'FinanceLoanApplication:View'])
  const { permits } = controls(t, script, 'permits', {
    workspace, staff: vue.ref(true), staffMenus: vue.ref([query.menu]), staffButtons
  })
  return vue.reactive({ permits, staffButtons })
}

function sample(from) {
  return { records: [{ id: String(from) }, { id: String(from + 1) }], total: 6 }
}

function mountSettlement(t) {
  const auth = grants(t)
  const offsets = []
  const list = () => useOffsetList(async from => { offsets.push(from); return sample(from) }, 2, String)
  // Run the list-selection branch of onShow after the route guard.
  const script = section(settlement, 'const categories:', 'const { theme') +
    section(settlement, 'const searchDraft', 'onLoad(') +
    'const drivers = list(), ledger = list()\n' +
    section(settlement, 'const searchPending', 'const ledger =') +
    section(settlement, 'const activeResource', 'onShow(') +
    'function onReturn() {\n' + section(settlement, 'const list = activeResource.value', '\n})') + '\n}\n' +
    section(settlement, 'watch([() => auth.session', '// #ifndef H5') +
    section(settlement, 'function search(')
  return controls(t, script, `auth, offsets, drivers, ledger, search, searchDraft, keyword,
    category, driver, choose, confirmBack, onReturn`, { auth, list, offsets, revealControl() {} })
}

test('return keeps both the filtered driver list and the selected ledger at their loaded depth', async t => {
  const page = mountSettlement(t)
  page.searchDraft.value = 'A'
  page.search('A')
  for (const list of [page.drivers, page.ledger]) {
    if (list === page.ledger) page.choose(page.drivers.records.value[3])
    await settled(list)
    await list.append()
    const before = list.records.value
    const returning = page.onReturn()
    assert.equal(list.records.value, before)
    await returning
    assert.deepEqual(list.records.value, before)
    await list.append()
    assert.deepEqual(page.offsets.splice(0), [0, 2, 0, 2, 4])
  }
  assert.equal(await page.confirmBack(), false)
  assert.equal(page.keyword.value, 'A')
  assert.equal(page.drivers.records.value.length, 6)
  assert.equal(await page.confirmBack(), true)
})

test('losing a fee category selects a permitted one and losing driver access clears both lists', async t => {
  const page = mountSettlement(t)
  page.searchDraft.value = 'B'
  page.search('B')
  await settled(page.drivers)
  page.choose(page.drivers.records.value[0])
  await settled(page.ledger)
  page.auth.staffButtons = [query.permission, 'FinanceLoanApplication:View']
  assert.equal(page.category.value, 'loan')
  assert.deepEqual(page.ledger.records.value, [])
  await settled(page.ledger)
  assert.equal(page.ledger.records.value.length, 2)
  page.auth.staffButtons = []
  assert.equal(page.driver.value, undefined)
  assert.equal(page.keyword.value, '')
  assert.equal(page.searchDraft.value, '')
  assert.deepEqual(page.drivers.records.value, [])
  assert.deepEqual(page.ledger.records.value, [])
})

const render = vue.compile(section(history, '<MobileLoadingStatus', '</template>').replace(/<\/view>\s*$/, ''), {
  isCustomElement: () => true
})

function mountHistory(t) {
  const auth = grants(t)
  const props = vue.reactive({ driver: 'A' })
  const exposed = {}
  const input = { read: sample }
  const page = controls(t, section(history, 'const tab ='), `records, total, overview, busy, error, moreError,
    moreBusy, hasMore, autoKey, reload, append, tab`, {
    props, auth, STAFF_PAGE_SIZE: 2, defineExpose: value => Object.assign(exposed, value),
    useOffsetList: (load, size) => useOffsetList(async (from, current) =>
      auth.permits('driverQuery') ? input.read(from) : load(from, current), size, String)
  })
  function find(type) {
    const pending = [render(vue.proxyRefs(page), [])]
    while (pending.length) {
      const node = pending.pop()
      if (node.type === type) return node
      if (Array.isArray(node.children)) pending.push(...node.children)
    }
  }
  return { ...page, ...exposed, props, auth, input, find }
}

test('refresh and retry keep the history group mounted with pagination paused', async t => {
  const page = mountHistory(t)
  await settled(page)
  await page.append()
  const before = page.records.value
  const request = Promise.withResolvers()
  page.input.read = () => request.promise
  const refreshing = page.refresh()
  assert.equal(page.refresh(), undefined)
  assert.equal(page.find('MobileLoadingStatus'), undefined)
  assert.equal(page.find('MobileListFooter').props['can-load-more'], false)
  request.reject(new Error('offline'))
  await refreshing
  assert.equal(page.records.value, before)
  assert.equal(page.find('MobileListFooter').props.count, 4)
  assert.equal(page.find('MobileListFooter').props['can-load-more'], false)
  page.input.read = sample
  page.find('MobileLoadError').props.onRetry()
  assert.equal(page.records.value, before)
  await settled(page)
  assert.equal(page.find('MobileLoadError'), undefined)
  assert.equal(page.find('MobileListFooter').props['can-load-more'], true)
})

test('switching driver or tab discards late history, and denied access removes the group', async t => {
  const page = mountHistory(t)
  await settled(page)
  for (const switchList of [() => { page.props.driver = 'B' }, () => { page.tab.value = 'qualification' }]) {
    const request = Promise.withResolvers()
    page.input.read = () => request.promise
    const old = page.refresh()
    page.input.read = sample
    switchList()
    assert.deepEqual(page.records.value, [])
    await settled(page)
    request.resolve(sample(4))
    await old
    assert.deepEqual(page.records.value, sample(0).records)
  }
  page.auth.staffButtons = []
  assert.deepEqual(page.records.value, [])
  assert.match(page.overview.value, /没有查询权限/)
  assert.equal(page.find('MobileListFooter'), undefined)
})
