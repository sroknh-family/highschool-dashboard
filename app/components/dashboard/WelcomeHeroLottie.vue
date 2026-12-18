<script setup lang="ts">
import type { AnimationItem } from 'lottie-web'
import animationData from '~/assets/lottie/welcome-hero-art.json'

const props = withDefaults(defineProps<{
  parallaxX?: number
  parallaxY?: number
}>(), {
  parallaxX: 0,
  parallaxY: 0,
})

const containerRef = ref<HTMLElement | null>(null)
const reduceMotion = ref(false)
let anim: AnimationItem | null = null
let disposed = false

const parallaxStyle = computed(() => {
  if (reduceMotion.value)
    return undefined
  return {
    transform: `translate3d(${props.parallaxX.toFixed(1)}px, ${props.parallaxY.toFixed(1)}px, 0) scale(1.03)`,
    transition: 'transform 420ms var(--ease-smooth)',
  }
})

function handleVisibilityChange() {
  if (!anim || reduceMotion.value)
    return
  if (document.hidden)
    anim.pause()
  else
    anim.play()
}

onMounted(async () => {
  if (!containerRef.value)
    return

  reduceMotion.value = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  try {
    const lottieMod = await import('lottie-web/build/player/lottie_light')
    if (disposed || !containerRef.value)
      return

    const player = lottieMod.default ?? lottieMod
    anim = player.loadAnimation({
      container: containerRef.value,
      renderer: 'svg',
      loop: true,
      autoplay: !reduceMotion.value,
      // Clone because lottie-web mutates animationData in place across mounts
      animationData: JSON.parse(JSON.stringify(animationData)),
      rendererSettings: {
        preserveAspectRatio: 'xMidYMid slice',
      },
    })

    if (reduceMotion.value) {
      anim.goToAndStop(90, true)
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
  catch {
    // Non-fatal fallback: ambient radial gradient glow still renders cleanly
  }
})

onBeforeUnmount(() => {
  disposed = true
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  if (anim) {
    anim.destroy()
    anim = null
  }
})
</script>

<template>
  <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden select-none">
    <div
      class="absolute inset-0"
      :style="{
        background: [
          'radial-gradient(56% 96% at 76% 42%, color-mix(in oklab, var(--primary) 15%, transparent) 0%, color-mix(in oklab, var(--chart-2) 9%, transparent) 46%, transparent 80%)',
          'radial-gradient(42% 72% at 88% 78%, color-mix(in oklab, var(--chart-3) 10%, transparent) 0%, transparent 72%)',
        ].join(', '),
      }"
    />
    <div
      ref="containerRef"
      class="absolute inset-0 opacity-100 will-change-transform dark:opacity-95"
      :style="parallaxStyle"
    />
  </div>
</template>
