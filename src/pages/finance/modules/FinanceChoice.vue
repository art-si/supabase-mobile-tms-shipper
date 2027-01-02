<script setup lang="ts">
import { computed, inject } from 'vue'
import { useOptionReload } from '@mobile-core/option-reload'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import type { Choice } from '@/utils/finance/finance'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ field: string; label: string; options: Choice[]; searchPlaceholder?: string; required?: boolean; disabled?: boolean; empty?: string; hint?: string }>()
const reloadOptions = inject<() => Promise<void>>('reloadFinanceOptions')
const selected = defineModel<string>({ required: true })
const emptyField = computed(() => !props.disabled && !selected.value && !props.options.length)
const { reload, reloading, reloadError } = useOptionReload(emptyField, { reloadOptions })
</script>

<template>
  <MobileField :field="field" :label="label" :required="required" :hint="hint">
    <MobileSelect v-model="selected" :field="field" :label="label" :options="options" :reload-options="emptyField ? undefined : reloadOptions" :disabled="disabled"
      :placeholder="'选择' + label" :search-placeholder="searchPlaceholder" :clearable="!required" :empty-label="empty || '暂无可用资料，请核对权限或联系财务。'" />
    <template v-if="emptyField && reloadOptions">
      <text v-if="reloadError" class="shipper-error" role="alert">刷新失败，请重试。</text>
      <MobileAction class="mobile-stack-item--tight" block variant="link" :disabled="reloading" @click="reload">{{ reloading ? '正在刷新…' : '刷新' + label }}</MobileAction>
    </template>
  </MobileField>
</template>
