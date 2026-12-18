<script setup lang="ts">
defineProps<{
  open: boolean
  loading: boolean
  code: string
  expiresAt: string
}>()

defineEmits<{
  'update:open': [value: boolean]
  'copy': []
}>()

const { formatDateTime } = useFormatters()
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent class="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Android Admin App Code</DialogTitle>
        <DialogDescription>
          Enter this code in the Class Admin Android app (or send /app to your Telegram bot). Valid for ~5–10 minutes.
        </DialogDescription>
      </DialogHeader>
      <div class="flex flex-col items-center gap-3 py-2">
        <Transition name="fade-swap" mode="out-in">
          <Skeleton v-if="loading" key="code-loading" class="h-12 w-48" />
          <div v-else :key="`code-ready-${code}`" class="flex flex-col items-center">
            <div class="motion-reveal-scale rounded-lg border bg-muted px-5 py-3 font-mono text-2xl font-bold tracking-widest">
              {{ code }}
            </div>
            <MotionSmoothCollapse :open="Boolean(expiresAt)" :inert="!expiresAt">
              <p class="pt-2 text-xs text-muted-foreground">
                Expires {{ formatDateTime(expiresAt) }}
              </p>
            </MotionSmoothCollapse>
          </div>
        </Transition>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" class="pressable" @click="$emit('update:open', false)">
          Close
        </Button>
        <Button type="button" class="pressable" :disabled="loading || !code" @click="$emit('copy')">
          <Icon name="i-lucide-copy" class="mr-2 size-4" />
          Copy Code
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
