import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'

// Keep transport and session dependencies out of these row-formatting checks.
const code = stripTypeScriptTypes(readFileSync(new URL('../src/utils/records/master-data.ts', import.meta.url), 'utf8'))
  .replace(/^import .* from '@\/api\/business'/m, 'const object = value => value ?? {}')
  .replace('@/utils/workspace', new URL('../src/utils/workspace.ts', import.meta.url).href)
const { addressOptionLabel, codedOption, fieldValue, masterFields, recordSummary, recordTitle } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
const address = {
  contact_name: '联系人甲', contact_phone: '13000000000', address_short_name: '一号库',
  region: '青岛', address_detail: '物流中心北区三期'
}
const visibleKeys = (kind, row, view) => masterFields(kind, false, {}, row, false, view).map(field => field.key)

test('cargo details retain the list identifiers without making them writable', () => {
  const row = { cargo_name: '钢板', cargo_code: 'B00-01', spec_model: '600×600×0.9mm', unit: '张', material_id: 'internal' }
  const details = masterFields('cargo', false, {}, row, false, true)
  assert.deepEqual(details.slice(0, 3).map(f => f.label), ['货物编码', '规格型号', '计量单位'])
  assert.deepEqual(details.slice(0, 3).map(f => fieldValue(row, f, false)), recordSummary('cargo', row))
  assert.ok(!details.some(f => f.key === 'material_id'))
  const edit = visibleKeys('cargo', row, false)
  assert.ok(!edit.includes('material_id'))
  for (const view of [true, false]) {
    const create = masterFields('cargo', true, {}, {}, false, view)
    assert.ok(create.some(f => f.key === 'material_id' && f.required))
    for (const key of ['cargo_code', 'spec_model', 'unit']) {
      assert.ok(!edit.includes(key))
      assert.ok(!create.some(f => f.key === key))
    }
  }
})

test('lookup keeps long codes distinct from names and handles missing or duplicate labels', () => {
  const code = 'ACC-' + '0'.repeat(48)
  assert.deepEqual(codedOption('a', '总成', code), { id: 'a', name: '总成', detail: code })
  assert.deepEqual(codedOption('b', '总成', '002'), { id: 'b', name: '总成', detail: '002' })
  assert.deepEqual(codedOption('c', ' ', '003'), { id: 'c', name: '003' })
  assert.deepEqual(codedOption('d', '装货站', null), { id: 'd', name: '装货站' })
  assert.deepEqual(codedOption('e', ' A1 ', 'A1'), { id: 'e', name: 'A1' })
})

test('restricted address, driver and vehicle fields never appear as raw values in lists, pickers or details', () => {
  for (const level of ['hidden', 'masked', undefined]) {
    const field_access = { contactPhone: level, addressDetail: level, vehicleIdentifiers: level }
    const row = { ...address, field_access }
    assert.equal(recordTitle('address', row), address.contact_name)
    assert.deepEqual(recordSummary('address', row), [])
    assert.equal(addressOptionLabel(row), address.contact_name)
    const driver = { phone: address.contact_phone, field_access }
    assert.ok(!recordSummary('driver', driver).includes(driver.phone))
    for (const view of [false, true]) {
      const keys = visibleKeys('address', row, view)
      for (const key of ['contact_phone', 'address_short_name', 'region', 'address_detail']) assert.ok(!keys.includes(key))
      assert.ok(!visibleKeys('driver', driver, view).includes('phone'))
      assert.ok(!visibleKeys('vehicle', { vin: 'VIN-PRIVATE', field_access }, view).includes('vin'))
    }
  }
})

test('read-only and editable fields stay separate and visible addresses are named once', () => {
  const row = { ...address, fieldAccess: { contactPhone: 'read', addressDetail: 'edit' } }
  assert.equal(recordTitle('address', row), '一号库')
  assert.equal(addressOptionLabel(row), '一号库 · 青岛 · 物流中心北区三期')
  assert.ok(visibleKeys('address', row, true).includes('contact_phone'))
  assert.ok(!visibleKeys('address', row, false).includes('contact_phone'))
  assert.ok(visibleKeys('address', row, false).includes('address_detail'))
  const noAlias = { ...row, address_short_name: '' }
  assert.equal(addressOptionLabel(noAlias), '物流中心北区三期 · 青岛')
  assert.deepEqual(recordSummary('address', noAlias), ['联系人甲', '青岛'])
})
