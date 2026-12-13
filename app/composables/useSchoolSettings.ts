import type { PublicSchoolBrandingDTO, SchoolSettingsDTO } from '#shared/types/domain'

const DEFAULT_SETTINGS: SchoolSettingsDTO = {
  id: 'default',
  school_name: 'Class Manager',
  teacher_name: null,
  logo_storage_path: null,
  logo_url: null,
  payment_qr_path: null,
  payment_qr_url: null,
  default_currency: 'USD',
  exchange_rate_khr: 4100,
  default_language: 'en',
  default_due_day: 5,
  payment_methods: ['cash', 'bank_transfer', 'khqr'],
  academic_year: '2026-2027',
  last_backup_at: null,
  updated_at: new Date(0).toISOString(),
}

export function useSchoolSettings() {
  const settings = useState<SchoolSettingsDTO>('school-settings', () => ({ ...DEFAULT_SETTINGS }))
  const loaded = useState<boolean>('school-settings-loaded', () => false)
  const loading = useState<boolean>('school-settings-loading', () => false)

  async function refreshSettings(force = false) {
    if (loading.value && !force)
      return settings.value
    loading.value = true
    try {
      const data = await $fetch<SchoolSettingsDTO>('/api/settings').catch(async () => {
        const pub = await $fetch<PublicSchoolBrandingDTO>('/api/settings/public').catch(() => null)
        if (!pub)
          return null
        return {
          ...settings.value,
          school_name: pub.school_name,
          default_language: pub.default_language,
          logo_url: pub.logo_url,
        }
      })
      if (data) {
        settings.value = data
        loaded.value = true
      }
      return settings.value
    }
    finally {
      loading.value = false
    }
  }

  async function loadPublicBranding() {
    const pub = await $fetch<PublicSchoolBrandingDTO>('/api/settings/public').catch(() => null)
    if (pub) {
      settings.value = {
        ...settings.value,
        school_name: pub.school_name,
        default_language: pub.default_language,
        logo_url: pub.logo_url,
      }
    }
    return settings.value
  }

  function setSettings(next: SchoolSettingsDTO) {
    settings.value = next
    loaded.value = true
  }

  const exchangeRateKhr = computed(() => {
    const rate = Number(settings.value.exchange_rate_khr)
    return Number.isFinite(rate) && rate > 0 ? rate : 4100
  })

  return {
    settings: readonly(settings),
    loaded: readonly(loaded),
    exchangeRateKhr,
    refreshSettings,
    loadPublicBranding,
    setSettings,
  }
}
