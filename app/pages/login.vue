<script setup lang="ts">
/**
 * /login
 *
 * Shows a single "Log in with Telegram" button.
 * Clicking it navigates to /api/auth/telegram/start which begins the OIDC flow.
 * The auth middleware redirects already-logged-in users away.
 */
definePageMeta({
  layout: 'blank',
  middleware: 'auth',
})

const route = useRoute()
const { locale, toggleLocale } = useLocale()
const { settings, loadPublicBranding } = useSchoolSettings()

onMounted(() => {
  void loadPublicBranding()
})

const errorTitle = computed(() => {
  if (route.query.error === 'cancelled')
    return locale.value === 'km' ? 'ការចូលត្រូវបានបោះបង់' : 'Sign in cancelled'
  if (route.query.error === 'expired')
    return locale.value === 'km' ? 'សម័យចូលបានផុតកំណត់' : 'Session expired'
  if (route.query.error === 'failed')
    return locale.value === 'km' ? 'ការចូលមិនបានសម្រេច' : 'Sign in failed'
  return ''
})

const errorMsg = computed(() => {
  if (route.query.error === 'cancelled')
    return locale.value === 'km' ? 'ការចូលត្រូវបានបោះបង់។ សូមព្យាយាមម្តងទៀត។' : 'Login was cancelled. Please try again.'
  if (route.query.error === 'expired')
    return locale.value === 'km' ? 'សម័យចូលបានផុតកំណត់។ សូមចុចចូលតាម Telegram ម្តងទៀត។' : 'Your login session expired. Please tap Log in with Telegram again.'
  if (route.query.error === 'failed')
    return locale.value === 'km' ? 'មិនអាចបញ្ចប់ការចូលតាម Telegram បានទេ។ សូមព្យាយាមម្តងទៀត។' : 'Telegram sign-in could not be completed. Please try again.'
  return null
})
</script>

<template>
  <div class="relative flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <div class="absolute top-4 right-4">
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="motion-pill pressable h-8 px-2.5 text-xs"
        @click="toggleLocale"
      >
        <Icon name="i-lucide-languages" class="mr-1.5 size-3.5 text-primary" />
        <Transition name="fade-swap" mode="out-in">
          <span :key="locale">
            {{ locale === 'en' ? 'EN / ខ្មែរ' : 'ខ្មែរ / EN' }}
          </span>
        </Transition>
      </Button>
    </div>

    <MotionReveal variant="scale" class="w-full max-w-sm">
      <Card class="motion-card">
        <CardHeader class="space-y-2 text-center">
          <MotionReveal variant="scale" :delay="40">
            <Transition name="fade-swap" mode="out-in">
              <img
                v-if="settings.logo_url"
                key="logo"
                :src="settings.logo_url"
                alt="School logo"
                class="mx-auto size-16 rounded-2xl border object-cover shadow-xs"
              >
              <MotionStateIllustration v-else key="illustration" name="telegram" size="lg" class="mx-auto" />
            </Transition>
          </MotionReveal>
          <MotionReveal :delay="80" class="space-y-1.5">
            <CardTitle class="text-2xl">
              {{ settings.school_name || 'Class Manager' }}
            </CardTitle>
            <CardDescription>
              {{ locale === 'km' ? 'ចូលប្រើដោយគណនី Telegram របស់អ្នកដើម្បីចូលទៅកាន់ថ្នាក់រៀន។' : 'Sign in with your Telegram account to access your class.' }}
            </CardDescription>
          </MotionReveal>
        </CardHeader>
        <CardContent class="space-y-3">
          <Transition name="fade-swap" mode="out-in">
            <Alert v-if="errorMsg" :key="`${String(route.query.error ?? '')}-${locale}`" variant="destructive" class="text-sm">
              <Icon name="i-lucide-alert-circle" class="size-4" />
              <AlertTitle>{{ errorTitle }}</AlertTitle>
              <AlertDescription>{{ errorMsg }}</AlertDescription>
            </Alert>
          </Transition>

          <MotionReveal :delay="120" class="space-y-3">
            <!--
              Plain anchor tag pointing to our server-side Telegram OIDC redirect.
            -->
            <a href="/api/auth/telegram/start" class="block">
              <Button class="motion-pill pressable group h-11 w-full gap-2 text-base">
                <Icon name="i-lucide-send" class="motion-icon-nudge size-4" />
                {{ locale === 'km' ? 'ចូលប្រើតាម Telegram' : 'Log in with Telegram' }}
              </Button>
            </a>

            <Button variant="outline" class="motion-pill pressable group h-10 w-full gap-2 text-sm" as-child>
              <NuxtLink to="/library">
                <Icon name="i-lucide-folder-open" class="motion-icon-nudge size-4 text-primary" />
                {{ locale === 'km' ? 'បើកមើលបណ្ណាល័យសិក្សាសាធារណៈ' : 'Browse Public Study Library' }}
              </NuxtLink>
            </Button>
          </MotionReveal>
        </CardContent>
        <MotionReveal variant="fade" :delay="160">
          <CardFooter class="flex flex-col gap-1.5 text-center">
            <p class="text-xs text-muted-foreground">
              {{ locale === 'km' ? 'មានតែគណនីដែលអនុម័តដោយគ្រូប៉ុណ្ណោះដែលអាចចូលប្រើបាន។' : 'Only accounts approved by the teacher can access the portal.' }}
            </p>
            <NuxtLink to="/docs" class="motion-pill pressable text-xs text-primary hover:underline">
              Read Feature Docs
            </NuxtLink>
            <p class="pt-1 text-[11px] text-muted-foreground/80">
              © {{ new Date().getFullYear() }} Sroknh Family
            </p>
          </CardFooter>
        </MotionReveal>
      </Card>
    </MotionReveal>
  </div>
</template>
