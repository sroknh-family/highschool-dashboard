<script setup lang="ts">
import type { StudentDTO } from '#shared/types/domain'

const props = withDefaults(defineProps<{
  open: boolean
  student?: StudentDTO | null
  saving?: boolean
}>(), {
  student: null,
  saving: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: { fullName: string, contact: string | null }]
}>()

const fullName = ref('')
const contact = ref('')

watch([() => props.open, () => props.student], ([isOpen, st]) => {
  if (!isOpen)
    return
  fullName.value = st?.full_name ?? ''
  contact.value = st?.contact ?? ''
}, { immediate: true })

const isEditing = computed(() => Boolean(props.student))

function handleSubmit() {
  if (!fullName.value.trim())
    return
  emit('submit', {
    fullName: fullName.value.trim(),
    contact: contact.value.trim() || null,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Edit Student' : 'Add Student' }}</DialogTitle>
        <DialogDescription>
          {{ isEditing ? 'Update student name or optional contact.' : 'Collect only minimal info needed for class management.' }}
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="space-y-2">
          <Label for="student-form-name">Full Name</Label>
          <Input id="student-form-name" v-model="fullName" placeholder="e.g. Alice Nguyen" required />
        </div>
        <div class="space-y-2">
          <Label for="student-form-contact">Contact (optional)</Label>
          <Input id="student-form-contact" v-model="contact" placeholder="e.g. Parent phone" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="$emit('update:open', false)">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : (isEditing ? 'Save Changes' : 'Save Student') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
