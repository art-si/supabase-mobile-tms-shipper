import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')

test('message symbols use accent and navigation chevrons stay muted on native order and inbox rows', () => {
  const order = source('components/business/order/TmsOrderCard/index.vue')
  const inbox = source('pages/message/index.vue')
  assert.match(order, /<MobileIcon\b[^>]*class="order-card__chevron"[^>]*name="chevron"[^>]*tone="muted"/)
  assert.match(inbox, /<MobileIcon\b[^>]*:name="isTodo\(item\) \? 'check' : 'message'"[^>]*tone="accent"/)
  assert.match(inbox, /<MobileIcon v-else\b[^>]*class="mobile-row__chevron"[^>]*name="chevron"[^>]*tone="muted"/)
})

test('staff and customer home headers pair the shipper manifest name with the existing mark', () => {
  const home = source('pages/home/index.vue')
  assert.ok(JSON.parse(source('manifest.json')).name.trim())
  assert.match(home, /import \{ name as shipperName \} from '\.\.\/\.\.\/manifest\.json'/)
  const headers = home.match(/<ShipperRootHeader\b[^>]*tab="home"[^>]*>/g)
  assert.equal(headers?.length, 2)
  for (const header of headers) assert.match(header, /:title="shipperName"/)
  const bar = source('components/business/layout/ShipperRootHeader/index.vue')
  assert.match(bar, /:mark-src="tab === 'home' \? mark : undefined"/)
  assert.match(bar, /const mark = staticAsset\('favicon\.svg'\)/)
  assert.ok(existsSync(new URL('../src/static/favicon.svg', import.meta.url)))
})

test('the staff inbox retains its count and hit target without a second glass background', () => {
  const bar = source('components/business/layout/ShipperRootHeader/index.vue')
  const trigger = bar.match(/<MobileAction\b[^>]*class="staff-inbox"[^>]*>/)?.[0]
  assert.match(trigger, /variant="icon"/)
  assert.match(trigger, /:aria-label="notificationLabel"/)
  assert.doesNotMatch(trigger, /glass-material|native-round-icon/)
  assert.match(bar, /\.staff-inbox\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/)
  assert.match(bar, /<MobileGlassBadge counter :label="inbox\.unread > 99 \? '99\+' : String\(inbox\.unread\)"/)
})

test('attachments keep the shared filename size and a gap before long names on native rows', () => {
  const attachments = source('components/business/records/BusinessAttachments/index.vue')
  assert.match(attachments, /class="mobile-row__label file-name"/)
  assert.match(attachments, /\.file-preview\s*\{[^}]*flex-direction:row;[^}]*min-height:44px;/)
  assert.match(attachments, /\.file-name\s*\{[^}]*flex:1;[^}]*min-width:0;[^}]*margin-left:10px;[^}]*overflow-wrap:anywhere;/)
  assert.match(attachments, /variant="link" :aria-label="'移除' \+ nameOf\(url, i\)"/)
})

test('driver exclusion remains a destructive confirmation with an unframed label', () => {
  const actions = source('pages/business/modules/transport/TransportActions.vue')
  const trigger = actions.match(/<MobileAction\b[^>]+@click="block"[^>]*>/)?.[0]
  assert.match(trigger, /tone="danger"/)
  assert.match(trigger, /variant="link"/)
  assert.doesNotMatch(trigger, /glass-material/)
  assert.match(trigger, /:disabled="locked" :loading="submitting"/)
  assert.match(actions, /perform\('Add','列入黑名单'[^]*?\},true\)/)
  assert.match(actions, /:destructive="dangerous" root-portal @confirm="execute"/)
})
