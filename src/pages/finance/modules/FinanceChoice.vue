<script setup lang="ts">
import { inject } from 'vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import type { Choice } from '@/utils/finance/finance'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
defineProps<{ field: string; label: string; options: Choice[]; searchPlaceholder?: string; required?: boolean; disabled?: boolean; empty?: string; hint?: string }>()
const reloadOptions = inject<() => Promise<void>>('reloadFinanceOptions')
const selected = defineModel<string>({ required: true })
</script>

<template>
  <MobileField :field="field" :label="label" :required="required" :hint="hint">
    <MobileSelect v-model="selected" :field="field" :label="label" :options="options" :reload-options="reloadOptions" :disabled="disabled"
      :placeholder="'选择' + label" :search-placeholder="searchPlaceholder" :clearable="!required" :empty-label="empty || '暂无可用资料，请核对权限或联系财务。'" />
  </MobileField>
</template>
