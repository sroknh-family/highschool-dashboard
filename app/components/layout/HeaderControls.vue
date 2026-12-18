<script setup lang="ts">
const { locale, displayCurrency, toggleLocale, toggleCurrency } = useLocale()
const colorMode = useColorMode()

function toggleColorMode() {
  colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <div class="flex items-center gap-1.5">
    <Button
      type="button"
      variant="outline"
      size="sm"
      class="motion-pill pressable h-8 px-2.5 text-xs font-medium"
      :title="locale === 'en' ? 'Switch to Khmer (ខ្មែរ)' : 'Switch to English'"
      @click="toggleLocale"
    >
      <Icon name="i-lucide-languages" class="mr-1.5 size-3.5 text-primary" />
      <Transition name="fade-swap" mode="out-in">
        <span :key="locale">{{ locale === 'en' ? 'EN / ខ្មែរ' : 'ខ្មែរ / EN' }}</span>
      </Transition>
    </Button>

    <Button
      type="button"
      variant="secondary"
      size="sm"
      class="motion-pill pressable h-8 px-2.5 text-xs font-semibold tabular-nums"
      title="Toggle display currency (USD / KHR)"
      @click="toggleCurrency"
    >
      <Transition name="fade-swap" mode="out-in">
        <span :key="displayCurrency">{{ displayCurrency === 'USD' ? '$ USD' : '៛ KHR' }}</span>
      </Transition>
    </Button>

    <Button
      type="button"
      variant="ghost"
      size="icon"
      class="motion-pill pressable size-8"
      title="Toggle theme"
      @click="toggleColorMode"
    >
      <Transition name="fade-swap" mode="out-in">
        <Icon :key="colorMode.value === 'dark' ? 'dark' : 'light'" :name="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" class="size-4" />
      </Transition>
    </Button>
  </div>
</template>
