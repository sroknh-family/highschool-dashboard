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
import {
  buildDuplicateGroupName,
  defaultPriceForCurrency,
  normalizeClassCurrency,
} from '#shared/utils/classUtils'

const props = withDefaults(defineProps<{
  open: boolean
  classItem?: ClassDTO | null
  duplicateFrom?: ClassDTO | null
  saving?: boolean
}>(), {
  classItem: null,
  duplicateFrom: null,
  saving: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: {
    subject: string
    grade: string
    group_name: string | null
    teacher_name: string
    schedule_time: string
    price: number
    currency: string
    description: string | null
    active: boolean
  }]
}>()

const { t } = useLocale()
const { settings } = useSchoolSettings()

const subject = ref<string>('Chemistry')
const grade = ref<string>('Grade 9')
const groupName = ref('')
const teacherName = ref('')
const teacherTouched = ref(false)
const selectedDays = ref<ClassDayKey[]>(['Mon', 'Wed', 'Fri'])
const startTime = ref('16:00')
const endTime = ref('17:00')
const price = ref<string>('15')
const priceTouched = ref(false)
const currency = ref('USD')
const description = ref('')
const active = ref(true)

const DAY_PRESETS: ReadonlyArray<{ label: string, days: ClassDayKey[] }> = [
  { label: 'Mon–Fri', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
  { label: 'M/W/F', days: ['Mon', 'Wed', 'Fri'] },
  { label: 'Tue/Thu', days: ['Tue', 'Thu'] },
  { label: 'Weekend', days: ['Sat', 'Sun'] },
]

const TIME_PRESETS: ReadonlyArray<{ label: string, start: string, end: string }> = [
  { label: '7:00–8:00 AM', start: '07:00', end: '08:00' },
  { label: '4:00–5:00 PM', start: '16:00', end: '17:00' },
  { label: '5:00–6:00 PM', start: '17:00', end: '18:00' },
  { label: '6:00–7:30 PM', start: '18:00', end: '19:30' },
]

watch([() => props.open, () => props.classItem, () => props.duplicateFrom], ([isOpen, item, dup]) => {
  if (!isOpen)
    return

  const source = item ?? dup
  const normalizedCur = normalizeClassCurrency(source?.currency || settings.value.default_currency || 'USD')

  if (source) {
    const normalizedSub = normalizeClassSubject(source.subject)
    const isKnown = CLASS_SUBJECTS.some(s => s.value === normalizedSub)
    subject.value = isKnown ? normalizedSub : 'Chemistry'
    grade.value = CLASS_GRADES.some(g => g.value === source.grade) ? (source.grade as string) : 'Grade 9'
    const parsedSchedule = parseClassSchedule(source.schedule_time)
    selectedDays.value = parsedSchedule.days
    startTime.value = parsedSchedule.startTime
    endTime.value = parsedSchedule.endTime
  }
  else {
    subject.value = 'Chemistry'
    grade.value = 'Grade 9'
    selectedDays.value = ['Mon', 'Wed', 'Fri']
    startTime.value = '16:00'
    endTime.value = '17:00'
  }

  groupName.value = item
    ? (item.group_name ?? '')
    : dup
      ? buildDuplicateGroupName(dup.group_name)
      : ''

  teacherName.value = source?.teacher_name ?? (settings.value.teacher_name?.trim() || '')
  teacherTouched.value = false
  currency.value = normalizedCur
  price.value = source ? String(source.price) : defaultPriceForCurrency(normalizedCur)
  priceTouched.value = Boolean(source)
  description.value = source?.description ?? ''
  active.value = item ? item.active : true
}, { immediate: true })

watch(currency, (nextCur) => {
  if (!props.open || props.classItem || props.duplicateFrom || priceTouched.value)
    return
  price.value = defaultPriceForCurrency(nextCur)
})

const legacyCurrency = computed(() => {
  const cur = currency.value.trim().toUpperCase()
  return cur && cur !== 'USD' && cur !== 'KHR' ? cur : null
})

const isEditing = computed(() => Boolean(props.classItem))
const isDuplicating = computed(() => !props.classItem && Boolean(props.duplicateFrom))
const isGradeValid = computed(() => CLASS_GRADES.some(g => g.value === grade.value))
const isTimeRangeValid = computed(() => Boolean(startTime.value && endTime.value && endTime.value > startTime.value))
const formattedSchedule = computed(() => formatClassSchedule(selectedDays.value, startTime.value, endTime.value))
const isPriceValid = computed(() => {
  const trimmed = String(price.value ?? '').trim()
  if (trimmed === '')
    return false
  const n = Number(trimmed)
  return Number.isFinite(n) && n >= 0
})

const canSubmit = computed(() =>
  Boolean(subject.value.trim())
  && isGradeValid.value
  && Boolean(teacherName.value.trim())
  && selectedDays.value.length > 0
  && isTimeRangeValid.value
  && Boolean(formattedSchedule.value)
  && isPriceValid.value,
)

const priceLabel = computed(() => {
  const cur = normalizeClassCurrency(currency.value)
  return cur === 'KHR' ? 'Monthly Tuition (KHR ៛)' : `Monthly Tuition (${cur})`
})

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

function applyTimePreset(start: string, end: string) {
  startTime.value = start
  endTime.value = end
}

function handleOpenChange(val: boolean) {
  if (!val && props.saving)
    return
  emit('update:open', val)
}

function handleSubmit() {
  teacherTouched.value = true
  if (!canSubmit.value)
    return

  const numericPrice = Number(String(price.value).trim())
  emit('submit', {
    subject: subject.value,
    grade: grade.value,
    group_name: groupName.value.trim() || null,
    teacher_name: teacherName.value.trim(),
    schedule_time: formattedSchedule.value,
    price: Number.isFinite(numericPrice) && numericPrice >= 0 ? numericPrice : 0,
    currency: normalizeClassCurrency(currency.value),
    description: description.value.trim() || null,
    active: active.value,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="handleOpenChange">
    <DialogContent class="max-h-[90svh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Edit Class' : isDuplicating ? 'Duplicate Class' : 'Create Class' }}</DialogTitle>
        <DialogDescription>
          {{ isEditing
            ? 'Update class subject, grade, teacher, days, time, or monthly price.'
            : isDuplicating
              ? 'Create a new class starting from an existing group and schedule.'
              : 'Choose a subject and grade, pick class days and start/end time, and set the tuition price.' }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-5" @submit.prevent="handleSubmit">
        <div class="space-y-3">
          <p class="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Class Details
          </p>
          <div class="grid gap-3.5 sm:grid-cols-2">
            <div class="space-y-1.5">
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

            <div class="space-y-1.5">
              <Label for="class-grade">Grade Category</Label>
              <Select v-model="grade">
                <SelectTrigger id="class-grade" class="w-full">
                  <SelectValue placeholder="Select grade (7–12)" />
                </SelectTrigger>
                <SelectContent>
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

            <div class="space-y-1.5">
              <Label for="class-group-name">{{ t('classes.groupName') }}</Label>
              <Input
                id="class-group-name"
                v-model="groupName"
                placeholder="e.g. Group A, Morning Class"
                maxlength="120"
              />
            </div>

            <div>
              <div class="space-y-1.5">
                <Label for="class-teacher">Teacher</Label>
                <Input
                  id="class-teacher"
                  v-model="teacherName"
                  placeholder="e.g. Chan Vesna"
                  required
                  @blur="teacherTouched = true"
                />
              </div>
              <MotionSmoothCollapse :open="teacherTouched && !teacherName.trim()" :inert="!(teacherTouched && !teacherName.trim())">
                <p class="pt-1.5 text-xs text-destructive">
                  Teacher name is required.
                </p>
              </MotionSmoothCollapse>
            </div>
          </div>
        </div>

        <div class="space-y-3 border-t pt-4">
          <p class="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Schedule
          </p>

          <div>
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <Label>Class Days</Label>
                <div class="flex flex-wrap items-center gap-1">
                  <button
                    v-for="preset in DAY_PRESETS"
                    :key="preset.label"
                    type="button"
                    class="motion-pill pressable rounded border border-transparent px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground"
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
                  class="motion-pill pressable inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors"
                  :class="selectedDays.includes(day.key)
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground'"
                  @click="toggleDay(day.key)"
                >
                  <Icon v-if="selectedDays.includes(day.key)" name="i-lucide-check" class="size-3.5 shrink-0" />
                  <span>{{ day.label }}</span>
                </button>
              </div>
            </div>
            <MotionSmoothCollapse :open="selectedDays.length === 0" :inert="selectedDays.length > 0">
              <p class="pt-2 text-xs text-destructive">
                Select at least one day.
              </p>
            </MotionSmoothCollapse>
          </div>

          <div>
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <Label>Time</Label>
                <div class="flex flex-wrap items-center gap-1">
                  <button
                    v-for="tp in TIME_PRESETS"
                    :key="tp.label"
                    type="button"
                    class="motion-pill pressable rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors"
                    :class="startTime === tp.start && endTime === tp.end
                      ? 'border-primary/50 bg-primary/10 text-primary'
                      : 'border-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground'"
                    @click="applyTimePreset(tp.start, tp.end)"
                  >
                    {{ tp.label }}
                  </button>
                </div>
              </div>

              <div class="grid gap-3.5 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <Label for="class-time-start" class="text-xs text-muted-foreground">From</Label>
                  <Input
                    id="class-time-start"
                    v-model="startTime"
                    type="time"
                    required
                  />
                </div>

                <div class="space-y-1.5">
                  <Label for="class-time-end" class="text-xs text-muted-foreground">To</Label>
                  <Input
                    id="class-time-end"
                    v-model="endTime"
                    type="time"
                    required
                  />
                </div>
              </div>
            </div>

            <MotionSmoothCollapse :open="!isTimeRangeValid || Boolean(formattedSchedule)" :inert="isTimeRangeValid && !formattedSchedule">
              <div class="pt-2">
                <Transition name="fade-swap" mode="out-in">
                  <p v-if="!isTimeRangeValid" key="time-error" class="text-xs text-destructive">
                    End time must be after start time.
                  </p>
                  <div
                    v-else-if="formattedSchedule"
                    key="time-preview"
                    class="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
                  >
                    <Icon name="i-lucide-clock" class="size-3.5 shrink-0 text-primary" />
                    <span class="font-medium text-foreground">{{ formattedSchedule }}</span>
                  </div>
                  <div v-else key="time-empty" />
                </Transition>
              </div>
            </MotionSmoothCollapse>
          </div>
        </div>

        <div class="border-t pt-4">
          <div class="space-y-3">
            <p class="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Tuition &amp; Notes
            </p>

            <div class="grid gap-3.5 sm:grid-cols-2">
              <div>
                <div class="space-y-1.5">
                  <Label for="class-price">{{ priceLabel }}</Label>
                  <Input
                    id="class-price"
                    v-model="price"
                    type="number"
                    min="0"
                    :step="currency === 'KHR' ? '100' : '0.01'"
                    required
                    @input="priceTouched = true"
                  />
                </div>
                <MotionSmoothCollapse :open="!isPriceValid" :inert="isPriceValid">
                  <p class="pt-1.5 text-xs text-destructive">
                    Enter a valid non-negative price.
                  </p>
                </MotionSmoothCollapse>
              </div>

              <div class="space-y-1.5">
                <Label for="class-currency">Currency</Label>
                <Select v-model="currency">
                  <SelectTrigger id="class-currency" class="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">
                      USD ($)
                    </SelectItem>
                    <SelectItem value="KHR">
                      KHR (៛)
                    </SelectItem>
                    <SelectItem v-if="legacyCurrency" :value="legacyCurrency">
                      {{ legacyCurrency }} (Legacy)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <MotionSmoothCollapse :open="isEditing" :inert="!isEditing">
            <p class="mt-3 rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              {{ t('classes.priceChangeHint') }}
            </p>
          </MotionSmoothCollapse>

          <div class="mt-3 space-y-1.5">
            <Label for="class-description">Description (optional)</Label>
            <Textarea
              id="class-description"
              v-model="description"
              placeholder="Level, room, or notes for students..."
              rows="2"
            />
          </div>

          <MotionSmoothCollapse :open="isEditing" :inert="!isEditing">
            <label class="mt-3 flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm motion-row">
              <input v-model="active" type="checkbox" class="size-4 rounded border-input accent-primary">
              <span>Active class (visible to students)</span>
            </label>
          </MotionSmoothCollapse>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="saving" @click="handleOpenChange(false)">
            Cancel
          </Button>
          <Button
            type="submit"
            class="pressable"
            :disabled="saving || !canSubmit"
          >
            {{ saving ? 'Saving...' : (isEditing ? 'Save Changes' : 'Create Class') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
