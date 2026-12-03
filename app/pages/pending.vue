<script setup lang="ts">
import { toast } from 'vue-sonner'

/**
 * /pending
 *
 * Shown when the user has authenticated with Telegram but their account
 * is still awaiting approval from the teacher.
 */
definePageMeta({
  layout: 'blank',
  middleware: 'auth',
})

const { user, refresh, logout } = useAuth()
const checking = ref(false)

async function checkStatus() {
  checking.value = true
  try {
    await refresh()
    if (user.value?.status === 'approved') {
      toast.success('Your account has been approved!')
      await navigateTo(user.value.role === 'admin' ? '/admin' : '/student')
      return
    }
    if (user.value?.status === 'rejected') {
      await navigateTo('/403')
      return
    }
    toast.info('Still waiting for teacher approval')
  }
  finally {
    checking.value = false
  }
}
</script>

<template>
  <div class="flex min-h-svh items-center justify-center bg-muted/30 p-4">
    <Card class="w-full max-w-md text-center">
      <CardHeader class="space-y-3">
        <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <Icon name="i-lucide-clock" class="size-6" />
        </div>
        <CardTitle class="text-2xl">
          Waiting for approval
        </CardTitle>
        <CardDescription>
          Your Telegram account has been registered and is waiting for your teacher to approve access. You'll be able to log in once it's approved.
        </CardDescription>
      </CardHeader>
      <CardFooter class="flex flex-wrap justify-center gap-3">
        <Button class="h-11 px-5" :disabled="checking" @click="checkStatus">
          <Icon name="i-lucide-refresh-cw" class="mr-2 size-4" :class="{ 'animate-spin': checking }" />
          Check Approval Status
        </Button>
        <Button variant="outline" class="h-11 px-5" @click="logout">
          <Icon name="i-lucide-log-out" class="mr-2 size-4" />
          Log out
        </Button>
      </CardFooter>
    </Card>
  </div>
</template>
