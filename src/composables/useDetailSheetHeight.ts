import { computed, ref, shallowRef, type Ref } from 'vue'
import type { ElementTarget } from '@mobile-core/form-focus'
// #ifdef H5
import { watch } from 'vue'
import { elementOf } from '@mobile-core/form-focus'
// #endif

/** Keep the shared sheet's safe-area and drag handling. Only fit short read-only details. */
export function useDetailSheetHeight(visible: Ref<boolean>, estimate: () => number | undefined) {
  const detailContent = shallowRef<ElementTarget>()
  const estimated = computed(estimate)
  const measured = ref(0)
  // #ifdef H5
  watch([visible, detailContent, estimated], ([open, target, height], _, cleanup) => {
    measured.value = 0
    const body = elementOf(target)
    if (!open || !height || !body) return
    function measure() {
      if (!body?.isConnected) return
      const scroll = body.closest('.mobile-sheet__body')
      const panel = body.closest('.mobile-sheet-frame__surface, .glass-sheet-frame') || body.closest('[role="dialog"]')
      if (!scroll || !panel) return
      const heading = scroll.getBoundingClientRect().top - panel.getBoundingClientRect().top
      const contentHeight = body.getBoundingClientRect().height
      if (heading > 0 && contentHeight > 0) measured.value = Math.ceil(heading + contentHeight + 12)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    cleanup(() => observer.disconnect())
  }, { flush: 'post' })
  // #endif
  const fitHeight = computed(() => estimated.value ? measured.value || estimated.value : undefined)
  return { detailContent, fitHeight }
}
