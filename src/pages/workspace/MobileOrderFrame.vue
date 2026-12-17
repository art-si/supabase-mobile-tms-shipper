<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue'
import { openWorkspaceApp } from '@mobile-core/workspace-sso'
import { SUPABASE_URL } from '@/api/supabase'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ destination: string }>()
const emit = defineEmits<{ error: []; back: [] }>()
const frame = ref<HTMLIFrameElement>()
const auth = useAuthStore()
const owner = auth.session?.user?.id
const current = () => Boolean(owner && auth.active && auth.staff && !auth.demo && auth.session?.user?.id === owner)
let disconnect: (() => void) | null = null
let timer: ReturnType<typeof setTimeout> | undefined

onMounted(() => {
  if (!frame.value || !current()) return emit('error')
  timer = setTimeout(() => emit('error'), 18000)
  disconnect = openWorkspaceApp({
    frame: frame.value,
    destination: props.destination,
    trustedOrigin: new URL(props.destination).origin,
    api: SUPABASE_URL,
    app: 'tms',
    isCurrent: current,
    onReturn: () => emit('back'),
    onConnect: () => clearTimeout(timer),
    readAccess: async () => {
      if (!(await auth.checkWorkspaceAccess('open')) || !current()) return null
      return auth.session?.access_token || null
    },
  })
  if (!disconnect) emit('error')
})
onScopeDispose(() => {
  clearTimeout(timer)
  disconnect?.()
})
</script>

<template>
  <iframe ref="frame" title="运输管理 · 发货开单" class="order-frame" referrerpolicy="no-referrer" />
</template>

<style scoped>
.order-frame { display: block; position: fixed; inset: 0; width: 100%; height: 100%; border: 0; }
</style>
