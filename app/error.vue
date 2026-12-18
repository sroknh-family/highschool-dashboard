<script setup lang="ts">
import { toast } from 'vue-sonner'

const props = defineProps<{
  error: {
    statusCode?: number
    message?: string
  }
}>()

const { bodyAppearanceClass } = useAppearance()
const route = useRoute()

useHead({
  bodyAttrs: {
    class: bodyAppearanceClass,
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

const copied = ref(false)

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
    copied.value = true
    toast.success('Diagnostic details copied')
    setTimeout(() => {
      copied.value = false
    }, 2000)
  }
  catch {
    toast.info(`Reference: ${errorRef.value}`)
  }
}
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <MotionReveal variant="scale" class="w-full max-w-md">
      <Card class="motion-card text-center">
        <CardHeader class="space-y-3">
          <MotionReveal variant="scale" :delay="40">
            <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <Icon name="i-lucide-alert-triangle" class="size-6" />
            </div>
          </MotionReveal>
          <MotionReveal :delay="90">
            <Transition name="fade-swap" mode="out-in">
              <div :key="statusCode" class="space-y-2">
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
              </div>
            </Transition>
          </MotionReveal>
        </CardHeader>
        <MotionReveal :delay="140">
          <CardFooter class="flex flex-wrap justify-center gap-2">
            <Button variant="outline" class="motion-pill pressable" @click="copyDiagnostics">
              <Transition name="fade-swap" mode="out-in">
                <span :key="copied ? 'copied' : 'copy'" class="inline-flex items-center">
                  <Icon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" class="mr-1.5 size-4" />
                  {{ copied ? 'Copied' : 'Copy Diagnostic Info' }}
                </span>
              </Transition>
            </Button>
            <Button variant="outline" class="motion-pill pressable" @click="handleReload">
              Reload
            </Button>
            <Button class="motion-pill pressable" @click="handleClear">
              Back to Home
            </Button>
          </CardFooter>
        </MotionReveal>
      </Card>
    </MotionReveal>
  </div>
</template>
