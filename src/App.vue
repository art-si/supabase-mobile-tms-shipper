<script setup lang="ts">
import { useAppBack } from '@mobile-core/app-back'
useAppBack()

import { useBusinessAppearance } from '@mobile-core/business-appearance'
import { SUPABASE_URL, SUPABASE_KEY } from '@/api/supabase'
import { onLaunch } from '@dcloudio/uni-app'
import { useAuthStore } from '@/stores/auth'
// #ifdef H5
import { hasMobileOAuthCallback } from '@mobile-core/mobile-oauth'
// #endif

onLaunch(() => {
  // #ifdef H5
  if (hasMobileOAuthCallback()) return
  // #endif
  useAuthStore().hydrate()
})

// #ifdef APP-ANDROID || APP-HARMONY
import { onShow } from '@dcloudio/uni-app'
import { receiveStaffEntry } from '@/utils/staff-inbox'
onShow(receiveStaffEntry)
// #endif

const appearanceAuth = useAuthStore()
useBusinessAppearance(() => appearanceAuth.session, SUPABASE_URL, SUPABASE_KEY)
// #ifdef H5
import { useAndroidWindowTheme } from '@mobile-core/android-window'
useAndroidWindowTheme()
// #endif

// #ifdef APP && VUE3-VAPOR
import { useNativeIconFont } from '@mobile-core/native-icon-font'
useNativeIconFont()
// #endif
</script>

<style lang="scss">
@use 'sass:meta';
@use '@mobile-core/styles/business-appearance.scss' as appearance;
@use '@mobile-core/styles/global.scss' as mobile;
@use '@mobile-core/styles/actions.scss' as actions;
@use '@mobile-core/styles/form.scss' as form;
@use '@mobile-core/styles/workspace.scss';
@use '@mobile-core/styles/grouped-list.scss' as grouped-list;

/* #ifdef MP-WEIXIN */
@include mobile.apply('tms', $embed-body-font: false);
/* #endif */
/* #ifndef MP-WEIXIN */
@include mobile.apply('tms');
/* #endif */
@include workspace.apply('shipper');
@include grouped-list.styles();
@include form.native-field-grid-cells;
// Leave room for the full phone number and its clear control.
.shipper-contact-fields { @include form.field-grid($min-width: 12rem); }
/* #ifdef APP && VUE3-VAPOR */
.shipper-contact-name { margin-bottom: 8px; }
/* #endif */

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
@include appearance.native-workbench('tms');
@if meta.mixin-exists('transport-apply', 'workspace') {
  @include workspace.transport-apply('shipper');
}
@if meta.mixin-exists('account-pages', 'appearance') {
  @include appearance.account-pages('.shipper-page');
}
@if meta.mixin-exists('operation-pages', 'appearance') {
  @include appearance.operation-pages('shipper', 'tms');
}
// Apply the native material after the grouped list and operation defaults.
@if meta.mixin-exists('glass-panels', 'workspace') {
  @include workspace.glass-panels('shipper', '.mobile-card-surface');
}

// Native workbench fields use resolved preset colors instead of CSS aliases.
/* #ifndef APP && VUE3-VAPOR */
.shipper-page.mobile-workspace {
  --tms-line-subtle: var(--mobile-workspace-line);
  --mobile-route-wrap: balance;
  --mobile-action-primary-radius: var(--mobile-control-radius);
  --mobile-field-background: var(--mobile-workspace-surface);
  --mobile-field-line: var(--mobile-workspace-line);
}
/* #endif */
.shipper-content { padding-top: var(--mobile-space-2); }
.shipper-card { --tms-surface-soft: var(--mobile-workspace-surface); }
.mobile-action.shipper-inline {
  min-width: var(--mobile-touch-min);
  min-height: var(--mobile-touch-min);
}

// Disabled text actions must not pick up uni-button's opaque light background.
@include actions.disabled-state('.mobile-action.shipper-inline') {
  color: var(--mobile-workbench-disabled-ink);
  background-color: transparent;
}
</style>
