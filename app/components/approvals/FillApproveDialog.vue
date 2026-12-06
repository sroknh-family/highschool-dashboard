<script setup lang="ts">
import type { AppUserDTO } from '#shared/types/domain'

const props = withDefaults(defineProps<{
  user: AppUserDTO | null
  saving?: boolean
}>(), {
  saving: false,
})

const emit = defineEmits<{
  close: []
  submit: [payload: { userId: string, fullName: string, contact: string | null }]
}>()

const fullName = ref('')
const contact = ref('')

watch(() => props.user, (u) => {
  if (!u)
    return
  fullName.value = u.name || (u.username ? `@${u.username}` : '')
  contact.value = u.username ? `@${u.username}` : ''
})

function handleSubmit() {
  if (!props.user || !fullName.value.trim())
    return
  emit('submit', {
    userId: props.user.id,
    fullName: fullName.value.trim(),
    contact: contact.value.trim() || null,
  })
}
</script>

<template>
  <Dialog :open="Boolean(user)" @update:open="val => { if (!val) $emit('close') }">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Fill Student Info & Approve</DialogTitle>
        <DialogDescription>
          Create a student record for {{ user?.name || user?.username || user?.telegram_id }} and approve their account in one step.
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="space-y-2">
          <Label for="fill-student-name">Student Full Name</Label>
          <Input id="fill-student-name" v-model="fullName" placeholder="e.g. Sokha Dara" required />
        </div>
        <div class="space-y-2">
          <Label for="fill-student-contact">Contact (optional)</Label>
          <Input id="fill-student-contact" v-model="contact" placeholder="Phone number or @username" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="$emit('close')">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : 'Create & Approve' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
