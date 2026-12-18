<script setup lang="ts">
/**
 * / (root)
 *
 * Server-side: fetch session from /api/auth/me and redirect immediately.
 * The auth middleware also runs, but doing the redirect here on the server
 * avoids a client-side flash.
 */
definePageMeta({
  layout: 'blank',
  middleware: 'auth',
})
</script>

<template>
  <div class="flex min-h-svh items-center justify-center p-4">
    <MotionReveal variant="scale" class="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <Icon name="i-lucide-loader-2" class="size-4 animate-spin text-primary" />
      <span>Redirecting…</span>
    </MotionReveal>
  </div>
</template>
