<script setup lang="ts">
import { ACCENT_PRESETS, DENSITY_OPTIONS } from '~/composables/useAppearance'

const { prefs, setAccent, setDensity } = useAppearance()
const colorMode = useColorMode()

const modeOptions = [
  { value: 'light', label: 'Light', icon: 'i-lucide-sun' },
  { value: 'dark', label: 'Dark', icon: 'i-lucide-moon' },
  { value: 'system', label: 'System', icon: 'i-lucide-monitor' },
] as const
</script>

<template>
  <div class="grid gap-5">
    <div class="space-y-2">
      <Label>Accent Color</Label>
      <div class="grid grid-cols-3 gap-2">
        <Button
          v-for="preset in ACCENT_PRESETS"
          :key="preset.id"
          type="button"
          variant="outline"
          class="motion-pill pressable justify-start gap-2"
          :class="{ 'border-2 border-primary bg-primary/10': prefs.accent === preset.id }"
          @click="setAccent(preset.id)"
        >
          <span
            class="flex size-4 shrink-0 items-center justify-center rounded-full border border-white/60 transition-transform duration-200"
            :class="{ 'scale-105': prefs.accent === preset.id }"
            :style="{ backgroundColor: preset.swatch }"
          >
            <Transition name="fade-swap" mode="out-in">
              <Icon v-if="prefs.accent === preset.id" key="checked" name="i-lucide-check" class="size-3 text-white" />
            </Transition>
          </span>
          <span class="truncate text-xs">{{ preset.label }}</span>
        </Button>
      </div>
    </div>

    <div class="space-y-2">
      <Label>Density</Label>
      <div class="grid grid-cols-3 gap-2">
        <Button
          v-for="option in DENSITY_OPTIONS"
          :key="option"
          type="button"
          variant="outline"
          class="motion-pill pressable justify-center"
          :class="{ 'border-2 border-primary bg-primary/10': prefs.density === option }"
          @click="setDensity(option)"
        >
          <span class="text-xs capitalize">{{ option }}</span>
        </Button>
      </div>
    </div>

    <div class="space-y-2">
      <Label>Color Mode</Label>
      <div class="grid grid-cols-3 gap-2">
        <Button
          v-for="mode in modeOptions"
          :key="mode.value"
          type="button"
          variant="outline"
          class="motion-pill pressable justify-center gap-1.5"
          :class="{ 'border-2 border-primary bg-primary/10': colorMode.preference === mode.value }"
          @click="colorMode.preference = mode.value"
        >
          <Icon :name="mode.icon" class="size-3.5" />
          <span class="text-xs">{{ mode.label }}</span>
        </Button>
      </div>
    </div>
  </div>
</template>
