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
const errorMsg = computed(() => {
  if (route.query.error === 'cancelled')
    return 'Login was cancelled. Please try again.'
  if (route.query.error === 'expired')
    return 'Your login session expired. Please tap Log in with Telegram again.'
  if (route.query.error === 'failed')
    return 'Telegram sign-in could not be completed. Please try again.'
  return null
})
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <MotionReveal class="w-full max-w-sm">
      <Card class="motion-card">
        <CardHeader class="space-y-2 text-center">
          <MotionStateIllustration name="telegram" size="lg" class="mx-auto" />
          <CardTitle class="text-2xl">
            Class Manager
          </CardTitle>
          <CardDescription>
            Sign in with your Telegram account to access your class.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-3">
          <Transition name="fade-swap">
            <Alert v-if="errorMsg" variant="destructive" class="text-sm">
              <Icon name="i-lucide-alert-circle" class="size-4" />
              <AlertTitle>Sign in cancelled</AlertTitle>
              <AlertDescription>{{ errorMsg }}</AlertDescription>
            </Alert>
          </Transition>

          <!--
            This is a plain anchor tag pointing to our server-side redirect.
            We deliberately do NOT use navigateTo() so the full browser navigation
            happens, which is required for Telegram to redirect back to our
            callback URL with the authorization code.
          -->
          <a href="/api/auth/telegram/start" class="block">
            <Button class="pressable h-11 w-full gap-2 text-base">
              <Icon name="i-lucide-send" class="size-4" />
              Log in with Telegram
            </Button>
          </a>
        </CardContent>
        <CardFooter class="justify-center">
          <p class="text-center text-xs text-muted-foreground">
            Only accounts approved by the teacher can access the portal.
          </p>
        </CardFooter>
      </Card>
    </MotionReveal>
  </div>
</template>
