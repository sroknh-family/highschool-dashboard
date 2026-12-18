<script setup lang="ts">
import type { AnimationItem } from 'lottie-web'
import animationData from '~/assets/lottie/welcome-hero-ribbon.json'

const containerRef = ref<HTMLElement | null>(null)
let anim: AnimationItem | null = null
let disposed = false
let reduceMotion = false

function handleVisibilityChange() {
  if (!anim || reduceMotion)
    return
  if (document.hidden)
    anim.pause()
  else
    anim.play()
}

onMounted(async () => {
  if (!containerRef.value)
    return

  reduceMotion = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  try {
    const lottieMod = await import('lottie-web/build/player/lottie_light')
    if (disposed || !containerRef.value)
      return

    const player = lottieMod.default
    anim = player.loadAnimation({
      container: containerRef.value,
      renderer: 'svg',
      loop: true,
      autoplay: !reduceMotion,
      animationData,
      rendererSettings: {
        preserveAspectRatio: 'xMidYMid slice',
      },
    })

    if (reduceMotion) {
      anim.goToAndStop(60, true)
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
  catch {
    // Non-fatal fallback: ambient radial glow still renders cleanly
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
        background: 'radial-gradient(62% 98% at 72% 45%, color-mix(in oklab, var(--primary) 16%, transparent) 0%, color-mix(in oklab, var(--chart-2) 10%, transparent) 48%, transparent 82%)',
      }"
    />
    <div
      ref="containerRef"
      class="absolute inset-0 opacity-90 dark:opacity-75"
    />
  </div>
</template>
