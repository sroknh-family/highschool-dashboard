export const ACCENT_PRESETS = [
  { id: 'default', label: 'Navy', swatch: 'oklch(0.285 0.088 258)' },
  { id: 'blue', label: 'Blue', swatch: 'oklch(0.623 0.214 259.815)' },
  { id: 'green', label: 'Green', swatch: 'oklch(0.723 0.219 149.579)' },
  { id: 'teal', label: 'Teal', swatch: 'oklch(0.60 0.118 184.704)' },
  { id: 'violet', label: 'Violet', swatch: 'oklch(0.606 0.25 292.717)' },
  { id: 'rose', label: 'Rose', swatch: 'oklch(0.645 0.246 16.439)' },
  { id: 'orange', label: 'Orange', swatch: 'oklch(0.705 0.213 47.604)' },
  { id: 'red', label: 'Red', swatch: 'oklch(0.637 0.237 25.331)' },
  { id: 'yellow', label: 'Yellow', swatch: 'oklch(0.795 0.184 86.047)' },
] as const

export const DENSITY_OPTIONS = ['default', 'scaled', 'mono'] as const

export type AccentPreset = (typeof ACCENT_PRESETS)[number]['id']
export type DensityMode = (typeof DENSITY_OPTIONS)[number]

export interface AppearancePrefs {
  accent: AccentPreset
  density: DensityMode
}

export const SIDEBAR_LAYOUT_CONFIG = {
  collapsible: 'offcanvas',
  side: 'left',
  variant: 'inset',
} as const

export function useAppearance() {
  const prefs = useCookie<AppearancePrefs>('sroknh_appearance', {
    default: () => ({
      accent: 'default',
      density: 'default',
    }),
  })

  const accentClass = computed(() => `accent-${prefs.value?.accent || 'default'}`)
  const densityClass = computed(() => `density-${prefs.value?.density || 'default'}`)
  const bodyAppearanceClass = computed(() => `${accentClass.value} ${densityClass.value}`)

  function setAccent(accent: AccentPreset) {
    prefs.value = {
      accent,
      density: prefs.value?.density || 'default',
    }
  }

  function setDensity(density: DensityMode) {
    prefs.value = {
      accent: prefs.value?.accent || 'default',
      density,
    }
  }

  return {
    prefs,
    accentClass,
    densityClass,
    bodyAppearanceClass,
    setAccent,
    setDensity,
    sidebarConfig: SIDEBAR_LAYOUT_CONFIG,
  }
}
