<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'
import { CLASS_GRADES, CLASS_SUBJECTS, normalizeClassSubject } from '#shared/constants/content'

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
    grade: string | null
    teacher_name: string
    schedule_time: string
    price: number
    currency: string
    description: string | null
    active: boolean
  }]
}>()

const subject = ref<string>('Chemistry')
const grade = ref<string>('Grade 12')
const teacherName = ref('')
const scheduleTime = ref('')
const price = ref<string>('80')
const currency = ref('USD')
const description = ref('')
const active = ref(true)

watch([() => props.open, () => props.classItem], ([isOpen, item]) => {
  if (!isOpen)
    return
  if (item) {
    const normalized = normalizeClassSubject(item.subject)
    const isKnown = CLASS_SUBJECTS.some(s => s.value === normalized)
    subject.value = isKnown ? normalized : 'Chemistry'
    grade.value = item.grade ?? '__none__'
  }
  else {
    subject.value = 'Chemistry'
    grade.value = 'Grade 12'
  }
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
    subject: subject.value,
    grade: grade.value === '__none__' ? null : grade.value,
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
          {{ isEditing ? 'Update class subject, grade, teacher, time, or monthly price.' : 'Choose a subject and grade, then set teacher name, class time, and tuition price.' }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2">
            <Label for="class-subject">Subject</Label>
            <Select v-model="subject">
              <SelectTrigger id="class-subject" class="w-full">
                <SelectValue placeholder="Select subject" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="sub in CLASS_SUBJECTS"
                  :key="sub.value"
                  :value="sub.value"
                >
                  {{ sub.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div class="space-y-2">
            <Label for="class-grade">Grade</Label>
            <Select v-model="grade">
              <SelectTrigger id="class-grade" class="w-full">
                <SelectValue placeholder="Select grade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  No grade
                </SelectItem>
                <SelectItem
                  v-for="g in CLASS_GRADES"
                  :key="g.value"
                  :value="g.value"
                >
                  {{ g.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div class="space-y-2">
            <Label for="class-teacher">Teacher</Label>
            <Input
              id="class-teacher"
              v-model="teacherName"
              placeholder="e.g. Chan Vesna"
              required
            />
          </div>

          <div class="space-y-2">
            <Label for="class-time">Time</Label>
            <Input
              id="class-time"
              v-model="scheduleTime"
              placeholder="e.g. Mon–Fri 4–5pm"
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
