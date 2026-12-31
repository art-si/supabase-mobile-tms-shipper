import { computed } from 'vue'
import regions from '../../assets/data/regions.json'

// A single owner for the region data keeps the WeChat page and line editor in separate chunks.
export const cities = computed(() => regions.flatMap(p => p.children.map(c => ({
  id: c.code, name: c.name, province: p.name, provinceId: p.code
}))))
export const districts = computed(() => regions.flatMap(p => p.children.flatMap(c => c.children.map(d => ({
  id: d.code, name: d.name, city: c.name, cityId: c.code, province: p.name, provinceId: p.code
})))))
export function place(code: string) {
  const location = districts.value.find(item => item.id === code)
  if (location) return {
    codes: [location.provinceId, location.cityId, code],
    name: [location.province, location.city, location.name].join(' / ')
  }
}
