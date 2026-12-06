<script setup lang="ts">
definePageMeta({
  layout: 'blank',
})

const router = useRouter()
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <MotionReveal class="w-full max-w-md">
      <Card class="motion-card text-center">
        <CardHeader class="space-y-3">
          <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <Icon name="i-lucide-server-crash" class="size-6" />
          </div>
          <p class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
            Error 500
          </p>
          <CardTitle class="text-2xl">
            Something went wrong
          </CardTitle>
          <CardDescription>
            An unexpected error occurred on the server. Please try again in a moment.
          </CardDescription>
        </CardHeader>
        <CardFooter class="flex justify-center gap-3">
          <Button variant="outline" class="pressable" @click="router.back()">
            Go Back
          </Button>
          <Button class="pressable" @click="navigateTo('/')">
            Back to Home
          </Button>
        </CardFooter>
      </Card>
    </MotionReveal>
  </div>
</template>
