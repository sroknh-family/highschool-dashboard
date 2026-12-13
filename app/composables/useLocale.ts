import type { AppCurrency, AppLocale } from '#shared/types/domain'
import type { I18nKey } from '~/constants/i18n'
import { I18N_MESSAGES } from '~/constants/i18n'

export function useLocale() {
  const localeCookie = useCookie<AppLocale>('app_locale', {
    default: () => 'en',
    sameSite: 'lax',
  })

  const currencyCookie = useCookie<AppCurrency>('app_currency', {
    default: () => 'USD',
    sameSite: 'lax',
  })

  const locale = computed<AppLocale>({
    get: () => (localeCookie.value === 'km' ? 'km' : 'en'),
    set: (val) => {
      localeCookie.value = val === 'km' ? 'km' : 'en'
    },
  })

  const displayCurrency = computed<AppCurrency>({
    get: () => (currencyCookie.value === 'KHR' ? 'KHR' : 'USD'),
    set: (val) => {
      currencyCookie.value = val === 'KHR' ? 'KHR' : 'USD'
    },
  })

  function setLocale(next: AppLocale) {
    locale.value = next
  }

  function toggleLocale() {
    locale.value = locale.value === 'en' ? 'km' : 'en'
  }

  function setDisplayCurrency(next: AppCurrency) {
    displayCurrency.value = next
  }

  function toggleCurrency() {
    displayCurrency.value = displayCurrency.value === 'USD' ? 'KHR' : 'USD'
  }

  function t(key: I18nKey, params?: Record<string, string | number>): string {
    const dict = I18N_MESSAGES[locale.value] ?? I18N_MESSAGES.en
    let template = dict[key] ?? I18N_MESSAGES.en[key] ?? key
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        template = template.replaceAll(`{${k}}`, String(v))
      }
    }
    return template
  }

  return {
    locale,
    displayCurrency,
    setLocale,
    toggleLocale,
    setDisplayCurrency,
    toggleCurrency,
    t,
  }
}
