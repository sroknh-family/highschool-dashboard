<script setup lang="ts">
definePageMeta({
  layout: 'blank',
})

const router = useRouter()
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <MotionReveal variant="scale" class="w-full max-w-md">
      <Card class="motion-card text-center">
        <CardHeader class="space-y-3">
          <MotionReveal variant="scale" :delay="40">
            <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon name="i-lucide-file-question" class="size-6" />
            </div>
          </MotionReveal>
          <MotionReveal :delay="90" class="space-y-2">
            <p class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
              Error 404
            </p>
            <CardTitle class="text-2xl">
              Page not found
            </CardTitle>
            <CardDescription>
              The page you are looking for does not exist or may have been moved.
            </CardDescription>
          </MotionReveal>
        </CardHeader>
        <MotionReveal :delay="140">
          <CardFooter class="flex justify-center gap-3">
            <Button variant="outline" class="motion-pill pressable" @click="router.back()">
              Go Back
            </Button>
            <Button class="motion-pill pressable" @click="navigateTo('/')">
              Back to Home
            </Button>
          </CardFooter>
        </MotionReveal>
      </Card>
    </MotionReveal>
  </div>
</template>
