<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'

const props = withDefaults(defineProps<{
  open: boolean
  classItem?: ClassDTO | null
  saving?: boolean
}>(), {
  classItem: null,
  saving: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: {
    subject: string
    teacher_name: string
    schedule_time: string
    price: number
    currency: string
    description: string | null
    active: boolean
  }]
}>()

const subject = ref('')
const teacherName = ref('')
const scheduleTime = ref('')
const price = ref<string>('80')
const currency = ref('USD')
const description = ref('')
const active = ref(true)

watch([() => props.open, () => props.classItem], ([isOpen, item]) => {
  if (!isOpen)
    return
  subject.value = item?.subject ?? ''
  teacherName.value = item?.teacher_name ?? ''
  scheduleTime.value = item?.schedule_time ?? ''
  price.value = item ? String(item.price) : '80'
  currency.value = item?.currency ?? 'USD'
  description.value = item?.description ?? ''
  active.value = item?.active ?? true
}, { immediate: true })

const isEditing = computed(() => Boolean(props.classItem))

function handleSubmit() {
  if (!subject.value.trim() || !teacherName.value.trim() || !scheduleTime.value.trim())
    return

  const numericPrice = Number(price.value)
  emit('submit', {
    subject: subject.value.trim(),
    teacher_name: teacherName.value.trim(),
    schedule_time: scheduleTime.value.trim(),
    price: Number.isFinite(numericPrice) && numericPrice >= 0 ? numericPrice : 0,
    currency: currency.value.trim().toUpperCase() || 'USD',
    description: description.value.trim() || null,
    active: active.value,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Edit Class' : 'Create Class' }}</DialogTitle>
        <DialogDescription>
          {{ isEditing ? 'Update class subject, teacher, time, or monthly price.' : 'Set subject, teacher name, class time, and tuition price so documents can be organized by class.' }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2 sm:col-span-2">
            <Label for="class-subject">Subject</Label>
            <Input
              id="class-subject"
              v-model="subject"
              placeholder="e.g. HTML & CSS, Mathematics Grade 10"
              required
            />
          </div>

          <div class="space-y-2">
            <Label for="class-teacher">Teacher</Label>
            <Input
              id="class-teacher"
              v-model="teacherName"
              placeholder="e.g. Teacher Sros"
              required
            />
          </div>

          <div class="space-y-2">
            <Label for="class-time">Time</Label>
            <Input
              id="class-time"
              v-model="scheduleTime"
              placeholder="e.g. Mon & Wed 18:00–19:30"
              required
            />
          </div>

          <div class="space-y-2">
            <Label for="class-price">Price</Label>
            <Input
              id="class-price"
              v-model="price"
              type="number"
              min="0"
              step="0.01"
              required
            />
          </div>

          <div class="space-y-2">
            <Label for="class-currency">Currency</Label>
            <Input
              id="class-currency"
              v-model="currency"
              placeholder="USD"
              maxlength="10"
            />
          </div>

          <div class="space-y-2 sm:col-span-2">
            <Label for="class-description">Description (optional)</Label>
            <Textarea
              id="class-description"
              v-model="description"
              placeholder="Level, room, or notes for students..."
              rows="2"
            />
          </div>
        </div>

        <label v-if="isEditing" class="flex cursor-pointer items-center gap-2 text-sm">
          <input v-model="active" type="checkbox" class="size-4 rounded border-input accent-primary">
          <span>Active class (visible to students)</span>
        </label>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="$emit('update:open', false)">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : (isEditing ? 'Save Changes' : 'Create Class') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
