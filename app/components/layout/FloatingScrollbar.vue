<script setup lang="ts">
const props = defineProps<{
  target: HTMLElement | null
}>()

const route = useRoute()

const railRef = ref<HTMLElement | null>(null)
const hasOverflow = ref(false)
const thumbHeight = ref(0)
const thumbTop = ref(0)
const isScrolling = ref(false)
const isHoveringRail = ref(false)
const isDragging = ref(false)

let hideTimer: ReturnType<typeof setTimeout> | undefined
let routeSyncTimer: ReturnType<typeof setTimeout> | undefined
let resizeObserver: ResizeObserver | null = null
let observedContentEl: Element | null = null
let activeTarget: HTMLElement | null = null
let dragStartY = 0
let dragStartScrollTop = 0

const isVisible = computed(() =>
  hasOverflow.value && (isScrolling.value || isHoveringRail.value || isDragging.value),
)

const thumbStyle = computed(() => ({
  height: `${thumbHeight.value}px`,
  transform: `translate3d(0, ${thumbTop.value}px, 0)`,
}))

function recalculate() {
  const el = props.target
  const rail = railRef.value
  if (!el) {
    hasOverflow.value = false
    return
  }

  const clientH = el.clientHeight
  const scrollH = el.scrollHeight
  const maxScroll = scrollH - clientH

  if (clientH <= 0 || maxScroll <= 2) {
    hasOverflow.value = false
    thumbHeight.value = 0
    thumbTop.value = 0
    return
  }

  hasOverflow.value = true
  const trackH = rail?.clientHeight || Math.max(0, clientH - 12)
  const ratio = clientH / scrollH
  const nextThumbH = Math.max(36, Math.min(trackH, Math.round(trackH * ratio)))
  const maxThumbTop = Math.max(0, trackH - nextThumbH)
  const scrollProgress = Math.min(1, Math.max(0, el.scrollTop / maxScroll))

  thumbHeight.value = nextThumbH
  thumbTop.value = Math.round(scrollProgress * maxThumbTop)
}

function pulseScrollVisibility() {
  isScrolling.value = true
  if (hideTimer)
    clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    isScrolling.value = false
  }, 900)
}

function handleScroll() {
  recalculate()
  pulseScrollVisibility()
}

function handleRailPointerDown(event: PointerEvent) {
  const el = props.target
  const rail = railRef.value
  if (!el || !rail || !hasOverflow.value)
    return
  if ((event.target as HTMLElement | null)?.dataset.thumb === 'true')
    return

  const rect = rail.getBoundingClientRect()
  const clickY = event.clientY - rect.top
  const maxThumbTop = Math.max(1, rect.height - thumbHeight.value)
  const targetThumbTop = Math.min(maxThumbTop, Math.max(0, clickY - thumbHeight.value / 2))
  const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
  el.scrollTo({
    top: (targetThumbTop / maxThumbTop) * maxScroll,
    behavior: 'smooth',
  })
}

function handleThumbPointerDown(event: PointerEvent) {
  const el = props.target
  if (!el || !hasOverflow.value)
    return
  event.preventDefault()
  event.stopPropagation()

  const thumbEl = event.currentTarget as HTMLElement | null
  thumbEl?.setPointerCapture(event.pointerId)

  isDragging.value = true
  dragStartY = event.clientY
  dragStartScrollTop = el.scrollTop
}

function handleThumbPointerMove(event: PointerEvent) {
  if (!isDragging.value)
    return
  const el = props.target
  const rail = railRef.value
  if (!el || !rail)
    return

  const maxThumbTop = Math.max(1, rail.clientHeight - thumbHeight.value)
  const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
  const deltaY = event.clientY - dragStartY
  el.scrollTop = Math.min(maxScroll, Math.max(0, dragStartScrollTop + (deltaY / maxThumbTop) * maxScroll))
}

function handleThumbPointerUp(event: PointerEvent) {
  if (!isDragging.value)
    return
  const thumbEl = event.currentTarget as HTMLElement | null
  if (thumbEl?.hasPointerCapture(event.pointerId)) {
    thumbEl.releasePointerCapture(event.pointerId)
  }
  isDragging.value = false
  pulseScrollVisibility()
}

function detach() {
  if (activeTarget) {
    activeTarget.removeEventListener('scroll', handleScroll)
    activeTarget = null
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  observedContentEl = null
}

function attach(el: HTMLElement | null) {
  detach()
  if (!el || !import.meta.client)
    return

  activeTarget = el
  el.addEventListener('scroll', handleScroll, { passive: true })

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (el.firstElementChild && el.firstElementChild !== observedContentEl) {
        if (observedContentEl)
          resizeObserver?.unobserve(observedContentEl)
        observedContentEl = el.firstElementChild
        resizeObserver?.observe(observedContentEl)
      }
      recalculate()
    })
    resizeObserver.observe(el)
    if (el.firstElementChild) {
      observedContentEl = el.firstElementChild
      resizeObserver.observe(observedContentEl)
    }
  }

  nextTick(recalculate)
}

watch(() => props.target, (el) => {
  attach(el)
}, { immediate: true })

watch(() => route.fullPath, () => {
  nextTick(recalculate)
  if (routeSyncTimer)
    clearTimeout(routeSyncTimer)
  routeSyncTimer = setTimeout(recalculate, 180)
})

onMounted(() => {
  if (props.target) {
    attach(props.target)
  }
})

onBeforeUnmount(() => {
  if (hideTimer)
    clearTimeout(hideTimer)
  if (routeSyncTimer)
    clearTimeout(routeSyncTimer)
  detach()
})
</script>

<template>
  <div
    ref="railRef"
    aria-hidden="true"
    class="absolute top-1.5 right-1 bottom-1.5 z-30 hidden w-3 select-none md:block"
    :class="hasOverflow ? 'pointer-events-auto' : 'pointer-events-none'"
    @pointerenter="isHoveringRail = true"
    @pointerleave="isHoveringRail = false"
    @pointerdown="handleRailPointerDown"
  >
    <div
      data-thumb="true"
      class="floating-scrollbar-thumb ml-auto rounded-full transition-[opacity,width,background-color] duration-200 will-change-transform"
      :class="[
        isVisible ? 'opacity-100' : 'opacity-0',
        isDragging ? 'is-dragging w-2' : isHoveringRail ? 'w-2' : 'w-1.5',
      ]"
      :style="thumbStyle"
      @pointerdown="handleThumbPointerDown"
      @pointermove="handleThumbPointerMove"
      @pointerup="handleThumbPointerUp"
      @pointercancel="handleThumbPointerUp"
    />
  </div>
</template>
