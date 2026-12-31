<script setup lang="ts">
defineOptions({ name: 'TmsStatusTag' })
import { computed } from 'vue'
import MobileStatusTag from '@mobile-core/components/MobileStatusTag.vue'
import { statusAppearance } from '@/utils/orders'

const props = defineProps<{
  status: string
  batch?: boolean
}>()

const appearance = computed(() => statusAppearance(props.status, Boolean(props.batch)))
</script>

<template>
  <MobileStatusTag hide-dot :label="appearance.label" :tone="appearance.tone" />
</template>
