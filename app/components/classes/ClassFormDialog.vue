<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'
import type { ClassDayKey } from '#shared/utils/classSchedule'
import { CLASS_GRADES, CLASS_SUBJECTS, normalizeClassSubject } from '#shared/constants/content'
import {
  CLASS_DAY_OPTIONS,
  formatClassSchedule,
  parseClassSchedule,
  sortClassDays,
} from '#shared/utils/classSchedule'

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

const { t } = useLocale()

const subject = ref<string>('Chemistry')
const grade = ref<string>('Grade 12')
const teacherName = ref('')
const selectedDays = ref<ClassDayKey[]>(['Mon', 'Wed', 'Fri'])
const startTime = ref('16:00')
const endTime = ref('17:00')
const price = ref<string>('80')
const currency = ref('USD')
const description = ref('')
const active = ref(true)

const DAY_PRESETS: ReadonlyArray<{ label: string, days: ClassDayKey[] }> = [
  { label: 'Mon–Fri', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
  { label: 'M/W/F', days: ['Mon', 'Wed', 'Fri'] },
  { label: 'Tue/Thu', days: ['Tue', 'Thu'] },
  { label: 'Weekend', days: ['Sat', 'Sun'] },
]

watch([() => props.open, () => props.classItem], ([isOpen, item]) => {
  if (!isOpen)
    return
  if (item) {
    const normalized = normalizeClassSubject(item.subject)
    const isKnown = CLASS_SUBJECTS.some(s => s.value === normalized)
    subject.value = isKnown ? normalized : 'Chemistry'
    grade.value = item.grade ?? '__none__'
    const parsedSchedule = parseClassSchedule(item.schedule_time)
    selectedDays.value = parsedSchedule.days
    startTime.value = parsedSchedule.startTime
    endTime.value = parsedSchedule.endTime
  }
  else {
    subject.value = 'Chemistry'
    grade.value = 'Grade 12'
    selectedDays.value = ['Mon', 'Wed', 'Fri']
    startTime.value = '16:00'
    endTime.value = '17:00'
  }
  teacherName.value = item?.teacher_name ?? ''
  price.value = item ? String(item.price) : '80'
  currency.value = item?.currency ?? 'USD'
  description.value = item?.description ?? ''
  active.value = item?.active ?? true
}, { immediate: true })

const isEditing = computed(() => Boolean(props.classItem))
const isTimeRangeValid = computed(() => Boolean(startTime.value && endTime.value && endTime.value > startTime.value))
const formattedSchedule = computed(() => formatClassSchedule(selectedDays.value, startTime.value, endTime.value))

function toggleDay(day: ClassDayKey) {
  if (selectedDays.value.includes(day)) {
    selectedDays.value = selectedDays.value.filter(d => d !== day)
  }
  else {
    selectedDays.value = sortClassDays([...selectedDays.value, day])
  }
}

function applyDayPreset(days: ClassDayKey[]) {
  selectedDays.value = sortClassDays(days)
}

function handleSubmit() {
  if (
    !subject.value.trim()
    || !teacherName.value.trim()
    || selectedDays.value.length === 0
    || !isTimeRangeValid.value
    || !formattedSchedule.value
  ) {
    return
  }

  const numericPrice = Number(price.value)
  emit('submit', {
    subject: subject.value,
    grade: grade.value === '__none__' ? null : grade.value,
    teacher_name: teacherName.value.trim(),
    schedule_time: formattedSchedule.value,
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
          {{ isEditing ? 'Update class subject, grade, teacher, days, time, or monthly price.' : 'Choose a subject and grade, pick class days and start/end time, and set the tuition price.' }}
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

          <div class="space-y-2 sm:col-span-2">
            <Label for="class-teacher">Teacher</Label>
            <Input
              id="class-teacher"
              v-model="teacherName"
              placeholder="e.g. Chan Vesna"
              required
            />
          </div>

          <div class="space-y-2 sm:col-span-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <Label>Class Days</Label>
              <div class="flex flex-wrap items-center gap-1">
                <button
                  v-for="preset in DAY_PRESETS"
                  :key="preset.label"
                  type="button"
                  class="rounded border border-transparent px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground"
                  @click="applyDayPreset(preset.days)"
                >
                  {{ preset.label }}
                </button>
              </div>
            </div>

            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="day in CLASS_DAY_OPTIONS"
                :key="day.key"
                type="button"
                :aria-pressed="selectedDays.includes(day.key)"
                class="pressable inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors"
                :class="selectedDays.includes(day.key)
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground'"
                @click="toggleDay(day.key)"
              >
                <Icon v-if="selectedDays.includes(day.key)" name="i-lucide-check" class="size-3.5 shrink-0" />
                <span>{{ day.label }}</span>
              </button>
            </div>
            <p v-if="selectedDays.length === 0" class="text-xs text-destructive">
              Select at least one day.
            </p>
          </div>

          <div class="space-y-2">
            <Label for="class-time-start">From</Label>
            <Input
              id="class-time-start"
              v-model="startTime"
              type="time"
              required
            />
          </div>

          <div class="space-y-2">
            <Label for="class-time-end">To</Label>
            <Input
              id="class-time-end"
              v-model="endTime"
              type="time"
              required
            />
          </div>

          <div class="sm:col-span-2">
            <p v-if="!isTimeRangeValid" class="text-xs text-destructive">
              End time must be after start time.
            </p>
            <div
              v-else-if="formattedSchedule"
              class="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            >
              <Icon name="i-lucide-clock" class="size-3.5 shrink-0 text-primary" />
              <span class="font-medium text-foreground">{{ formattedSchedule }}</span>
            </div>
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
            <p v-if="isEditing" class="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              {{ t('classes.priceChangeHint') }}
            </p>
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
          <Button
            type="submit"
            class="pressable"
            :disabled="saving || selectedDays.length === 0 || !isTimeRangeValid"
          >
            {{ saving ? 'Saving...' : (isEditing ? 'Save Changes' : 'Create Class') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
