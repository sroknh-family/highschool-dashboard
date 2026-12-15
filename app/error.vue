<script setup lang="ts">
import { toast } from 'vue-sonner'

const props = defineProps<{
  error: {
    statusCode?: number
    message?: string
  }
}>()

const { theme } = useAppSettings()
const route = useRoute()

useHead({
  bodyAttrs: {
    class: computed(() => `color-${theme.value?.color || 'default'} theme-${theme.value?.type || 'default'}`),
  },
})

const statusCode = computed(() => props.error?.statusCode || 500)
const safeMessage = computed(() =>
  statusCode.value >= 500
    ? 'An unexpected server error occurred. Please try again or copy the diagnostic info below.'
    : (props.error?.message || 'An unexpected error occurred.'),
)

const errorRef = useState('last-error-ref', () => {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `ERR-${stamp}-${suffix}`
})

function handleReload() {
  if (import.meta.client)
    window.location.reload()
}

function handleClear() {
  clearError({ redirect: '/' })
}

async function copyDiagnostics() {
  const lines = [
    `Reference: ${errorRef.value}`,
    `Status: ${statusCode.value}`,
    `Route: ${route.fullPath}`,
    `Timestamp: ${new Date().toISOString()}`,
    `Online: ${typeof navigator !== 'undefined' ? String(navigator.onLine) : 'unknown'}`,
    `Browser: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'ssr'}`,
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    toast.success('Diagnostic details copied')
  }
  catch {
    toast.info(`Reference: ${errorRef.value}`)
  }
}
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <MotionReveal class="w-full max-w-md">
      <Card class="motion-card text-center">
        <CardHeader class="space-y-3">
          <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <Icon name="i-lucide-alert-triangle" class="size-6" />
          </div>
          <p class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
            Error {{ statusCode }}
          </p>
          <CardTitle class="text-2xl">
            {{ statusCode === 404 ? 'Page not found' : 'Something went wrong' }}
          </CardTitle>
          <CardDescription>
            {{ safeMessage }}
          </CardDescription>
          <p class="font-mono text-xs text-muted-foreground">
            Ref: {{ errorRef }}
          </p>
        </CardHeader>
        <CardFooter class="flex flex-wrap justify-center gap-2">
          <Button variant="outline" class="pressable" @click="copyDiagnostics">
            <Icon name="i-lucide-copy" class="mr-1.5 size-4" />
            Copy Diagnostic Info
          </Button>
          <Button variant="outline" class="pressable" @click="handleReload">
            Reload
          </Button>
          <Button class="pressable" @click="handleClear">
            Back to Home
          </Button>
        </CardFooter>
      </Card>
    </MotionReveal>
  </div>
</template>
