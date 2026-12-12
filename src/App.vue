<script setup lang="ts">
import { useBusinessAppearance } from '@mobile-core/business-appearance'
import { SUPABASE_URL, SUPABASE_KEY } from '@/api/supabase'
import { onLaunch } from '@dcloudio/uni-app'
import { useAuthStore } from '@/stores/auth'
// #ifdef H5
import { App as NativeApp } from '@capacitor/app'
import { registerAndroidBackHandler } from '@mobile-core/android-back'
// #endif

onLaunch(() => {
  useAuthStore().hydrate()
  // #ifdef H5
  registerAndroidBackHandler(NativeApp)
  // #endif
})

const appearanceAuth = useAuthStore()
useBusinessAppearance(() => appearanceAuth.session, SUPABASE_URL, SUPABASE_KEY)
</script>

<style lang="scss">
@use '@mobile-core/styles/business-appearance.scss' as appearance;
@use '@mobile-core/styles/global.scss' as mobile;
@use '@mobile-core/styles/actions.scss' as actions;
@use '@mobile-core/styles/workspace.scss';
@use '@mobile-core/styles/grouped-list.scss' as grouped-list;

@include mobile.apply('tms');
@include workspace.apply('shipper');
@include grouped-list.styles();

page {
  min-height: 100%;
  background: var(--tms-bg);
  color: var(--tms-text);
  font-family: var(--tms-font-family);
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}

/* #ifdef H5 */
html,
body {
  margin: 0;
  background: var(--tms-bg);
}
/* #endif */

@include appearance.apply('tms', '.shipper-page');

// Disabled text actions must not pick up uni-button's opaque light background.
@include actions.disabled-state('.shipper-page .mobile-action.shipper-inline') {
  color: var(--mobile-workbench-disabled-ink);
  background-color: transparent;
}
</style>
