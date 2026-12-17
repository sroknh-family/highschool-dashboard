<script setup lang="ts">
import { ConfigProvider } from 'reka-ui'
import { Toaster } from '@/components/ui/sonner'
import 'vue-sonner/style.css'

const colorMode = useColorMode()
const themeColor = computed(() => colorMode.value === 'dark' ? '#0f172a' : '#ffffff')
const { bodyAppearanceClass } = useAppearance()
const { locale } = useLocale()
const { settings } = useSchoolSettings()

const pageTitle = computed(() => settings.value.school_name || 'Class Manager')
const description = 'High school class management portal for teachers and students by Sroknh Family.'

useHead({
  meta: [
    { charset: 'utf-8' },
    { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    { key: 'theme-color', name: 'theme-color', content: themeColor },
  ],
  link: [
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
  ],
  htmlAttrs: {
    lang: computed(() => locale.value),
  },
  bodyAttrs: {
    class: bodyAppearanceClass,
  },
})

useSeoMeta({
  title: pageTitle,
  description,
  ogTitle: pageTitle,
  ogDescription: description,
})

const router = useRouter()
useKeyChord('g', 'h', () => {
  void router.push('/admin')
})
</script>

<template>
  <Body class="overscroll-none bg-background text-foreground antialiased">
    <ConfigProvider dir="ltr">
      <div id="app" vaul-drawer-wrapper class="relative">
        <NuxtLoadingIndicator color="var(--primary)" :height="2" :throttle="120" />
        <NuxtLayout>
          <NuxtPage />
        </NuxtLayout>
      </div>

      <Toaster :theme="colorMode.preference as any || 'system'" />
    </ConfigProvider>
  </Body>
</template>
