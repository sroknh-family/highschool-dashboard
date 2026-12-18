<script setup lang="ts">
definePageMeta({
  layout: 'blank',
})

const router = useRouter()
const { logout } = useAuth()
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <MotionReveal variant="scale" class="w-full max-w-md">
      <Card class="motion-card text-center">
        <CardHeader class="space-y-3">
          <MotionReveal variant="scale" :delay="40">
            <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <Icon name="i-lucide-shield-alert" class="size-6" />
            </div>
          </MotionReveal>
          <MotionReveal :delay="90" class="space-y-2">
            <p class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
              Error 403
            </p>
            <CardTitle class="text-2xl">
              Access denied
            </CardTitle>
            <CardDescription>
              You do not have permission to view this page, or your account has not been approved by the teacher.
            </CardDescription>
          </MotionReveal>
        </CardHeader>
        <MotionReveal :delay="140">
          <CardFooter class="flex flex-wrap justify-center gap-3">
            <Button variant="outline" class="motion-pill pressable" @click="router.back()">
              Go Back
            </Button>
            <Button variant="outline" class="motion-pill pressable" @click="navigateTo('/')">
              Back to Home
            </Button>
            <Button class="motion-pill pressable" @click="logout">
              Log out / Switch Account
            </Button>
          </CardFooter>
        </MotionReveal>
      </Card>
    </MotionReveal>
  </div>
</template>
