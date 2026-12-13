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
      class="pressable h-8 px-2.5 text-xs font-medium"
      :title="locale === 'en' ? 'Switch to Khmer (ខ្មែរ)' : 'Switch to English'"
      @click="toggleLocale"
    >
      <Icon name="i-lucide-languages" class="mr-1.5 size-3.5 text-primary" />
      <span>{{ locale === 'en' ? 'EN / ខ្មែរ' : 'ខ្មែរ / EN' }}</span>
    </Button>

    <Button
      type="button"
      variant="secondary"
      size="sm"
      class="pressable h-8 px-2.5 text-xs font-semibold tabular-nums"
      title="Toggle display currency (USD / KHR)"
      @click="toggleCurrency"
    >
      {{ displayCurrency === 'USD' ? '$ USD' : '៛ KHR' }}
    </Button>

    <Button
      type="button"
      variant="ghost"
      size="icon"
      class="pressable size-8"
      title="Toggle theme"
      @click="toggleColorMode"
    >
      <Icon :name="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" class="size-4" />
    </Button>
  </div>
</template>
