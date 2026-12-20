import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { chromium } from 'playwright'

// A build made with VITE_SUPABASE_URL=https://shipper.invalid keeps the fixture offline.
assert.ok(process.env.TMS_DETAIL_BUILD, 'Set TMS_DETAIL_BUILD to a fixture H5 build')
const root = resolve(process.env.TMS_DETAIL_BUILD)
const images = resolve(process.env.TMS_DETAIL_IMAGES || 'artifacts/shipper-order-lifecycle')
const origin = 'http://127.0.0.1:5194'
const orderId = 'fixture-order-a'
const orderNo = 'YD20261214-0051'
const date = (hour) => '2026-12-14T' + String(hour).padStart(2, '0') + ':00:00Z'
function batch(status, index = 1, overrides = {}) {
  return {
    id: 'batch-' + index, waybillNo: orderNo + '-' + index,
    status, quantity: 60, dispatchedAt: date(3), departedAt: null, arrivedAt: null, receiptAt: null,
    signedQuantity: null, exceptionQuantity: null, sharedWaybill: false, receiptPaths: [],
    ...overrides
  }
}

const sent = batch('transporting', 2, { departedAt: date(5) })
const signed = batch('signed', 1, {
  departedAt: date(4), arrivedAt: date(6), receiptAt: date(7), signedQuantity: 58, exceptionQuantity: 2,
  receiptPaths: ['/static/demo/receipt.png']
})
const shared = batch('completed', 3, {
  quantity: 35, signedQuantity: 32, exceptionQuantity: 3, receiptAt: date(7), sharedWaybill: true
})
const cancelled = batch('cancelled', 4, { quantity: 0 })
const customer = {
  id: orderId, orderNo, origin: '杭州临平仓', destination: '苏州示例物流园',
  cargoName: '纸箱与包装耗材', cargoQuantity: 120, cargoUnit: '件', cargoWeightKg: 100, cargoVolumeM3: 12,
  createdAt: date(1), sender: { name: '发货测试', phone: '', address: '' },
  receiver: { name: '收货测试', phone: '', address: '' },
  remark: null, signedAt: null, cargo: [{ name: '纸箱与包装耗材', quantity: 120, unit: '件', weightKg: 100, volumeM3: 12 }]
}
const states = [
  ['created', [], 1, '委托已提交，等待物流服务商配载派车。'],
  ['pending_load', [], 1, '配载派车后，指定司机才能接单。'],
  ['partially_dispatched', [batch('pending')], 1, '部分货物已配载，其余批次仍待安排。各批次状态见下方。'],
  ['pending_order', [batch('pending')], 2, '已配载，等待司机接单。'],
  ['pending_pickup', [batch('accepted')], 3, '司机已接单，等待提货。'],
  ['transporting', [sent], 3, '货物运输中，可查看各批次进度。'],
  ['partially_signed', [signed, sent], 3, '订单尚未全部签收，请按批次核对实收和异常。'],
  ['partially_signed', [shared, cancelled], 3, '订单尚未全部签收，请按批次核对实收和异常。'],
  ['signed', [signed], 4, '订单已签收，可在下方查看已归档的回单。'],
  ['completed', [{ ...signed, status: 'completed' }], 4, '运输已完成，可在下方查看已归档的回单。'],
  ['cancelled', [], null, '此订单已取消。']
]

await mkdir(images, { recursive: true })
const browser = await chromium.launch({ channel: process.env.TMS_SMOKE_BROWSER || 'chrome' })
const unexpected = [], writes = [], errors = []
try {
  for (const [width, height, colorScheme] of [[320, 680, 'dark'], [390, 844, 'light'], [740, 350, 'dark']]) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme, isMobile: true, hasTouch: true })
    let payload = null, loadingGate, missing = false, reads = 0
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('tms-shipper-session', JSON.stringify({
        access_token: 'customer-fixture', refresh_token: 'customer-fixture',
        expires_at: Math.floor(Date.now() / 1000) + 600, user: { id: 'customer-fixture' }
      }))
    })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) {
        const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
        const local = relative(root, file)
        if (isAbsolute(local) || local.startsWith('..')) return route.fulfill({ status: 404 })
        return route.fulfill({ path: file })
      }
      if (url.origin === 'https://shipper.invalid' && url.pathname === '/functions/v1/tms-shipper') {
        const headers = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'apikey, authorization, content-type' }
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        const action = request.postDataJSON()
        if (action.action === 'detail' && action.params.id === orderId && request.headers().authorization === 'Bearer customer-fixture') {
          reads++
          if (loadingGate) await loadingGate
          return missing
            ? route.fulfill({ status: 404, headers, json: { code: 'SHIPPER_ORDER_NOT_FOUND' } })
            : route.fulfill({ headers, json: payload })
        }
        writes.push(action.action)
      } else if (url.origin === 'https://shipper.invalid' && url.pathname === '/auth/v1/user') {
        const headers = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' }
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        assert.equal(request.method(), 'GET')
        assert.equal(request.headers().authorization, 'Bearer customer-fixture')
        return route.fulfill({ headers, json: { id: 'customer-fixture' } })
      } else if (url.origin !== 'https://tongji-collector.dcloud.net.cn'
        && url.href !== 'https://cdn.dcloud.net.cn/img/shadow-grey.png') {
        unexpected.push(url.origin + url.pathname)
      }
      return route.fulfill({ status: 204 })
    })
    page.setDefaultTimeout(15000)
    const exact = (name) => page.getByText(name, { exact: true })
    const step = page.getByRole('progressbar', { name: '运输进度' })
    const refresh = page.getByRole('button', { name: '刷新进度', exact: true })
    function assertNoActions() {
      return page.getByRole('button', { name: /派车|提货|办理签收|装货打卡|接单|取消订单|发货开单/ }).count()
    }
    let i = 0
    for (const [status, batches, current, note] of states) {
      payload = { ...customer, status, batches, signedAt: ['signed', 'completed'].includes(status) ? date(7) : null }
      if (!i || status === 'cancelled') {
        await page.goto(origin + '/#/pages/order/detail?id=' + orderId)
        // A same-URL navigation can retain the current hash route.
        if (i) await page.reload()
      } else {
        const expectedReads = reads + 1
        await refresh.click()
        await page.waitForFunction(() => document.querySelector('.detail-progress__refresh')?.getAttribute('aria-busy') === 'false')
        assert.equal(reads, expectedReads)
      }
      await exact(note).waitFor()
      if (current !== null) assert.equal(await step.getAttribute('aria-valuenow'), String(current), status)
      else assert.equal(await step.count(), 0)
      assert.equal(await assertNoActions(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
      if (batches.length === 0) {
        const gap = await page.locator('.detail-no-batch').evaluate((row) => {
          const icon = row.querySelector('.detail-status-icon').getBoundingClientRect()
          return row.querySelector('.detail-no-batch__copy').getBoundingClientRect().left - icon.right
        })
        assert.ok(gap >= 8, `${status} batch icon gap ${gap}px at ${width}px`)
      }
      if (status === 'pending_order') {
        await exact('本单配载 60 件').waitFor()
        assert.equal(await exact('本单发运 60 件').count(), 0)
      }
      if (status === 'partially_signed' && batches[0] === signed) {
        await exact('2 个批次').waitFor()
        await exact('已签收 1').waitFor()
        await exact('待完成 1').waitFor()
        await exact('异常 2 件').waitFor()
        await page.getByRole('button', { name: '预览第 1 张回单' }).first().waitFor()
      }
      if (status === 'partially_signed' && batches[0] === shared) {
        await exact('已签收 1').waitFor()
        await exact('已取消 1').waitFor()
        await exact('签收 32 件').waitFor()
        await exact('异常 3 件').waitFor()
        await exact('如需合单回单，请联系物流服务商。').waitFor()
        assert.equal(await page.getByRole('button', { name: '预览第 1 张回单' }).count(), 0)
      }
      if (!i || status === 'pending_load' || status === 'partially_signed' || status === 'completed' || status === 'cancelled') {
        await page.screenshot({ path: resolve(images, width + '-' + i + '-' + status + '.png'), fullPage: true })
      }
      i++
    }
    missing = true
    let showError
    loadingGate = new Promise((done) => { showError = done })
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.getByText('正在加载订单详情…').waitFor()
    } finally {
      showError()
    }
    await page.getByRole('button', { name: '返回订单', exact: true }).waitFor()
    assert.equal(await page.getByText(orderNo, { exact: true }).count(), 0)
    await context.close()
    console.log('pass', width, colorScheme, i, 'states, reads', reads)
  }
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
  assert.deepEqual(unexpected, [])
} finally {
  await browser.close()
}
