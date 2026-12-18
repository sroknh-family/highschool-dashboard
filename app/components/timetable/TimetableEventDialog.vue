<script setup lang="ts">
import type { CreateTimetableEventInput } from '#shared/schemas/timetable'
import type { TimetableColor, TimetableEventDTO } from '#shared/types/domain'
import { timeToMinutes, toLocalIsoDate } from '#shared/utils/timetable'
import { TIMETABLE_COLOR_OPTIONS } from '~/composables/useTimetable'

const props = withDefaults(defineProps<{
  open: boolean
  eventItem?: TimetableEventDTO | null
  initialDate?: string
  initialStartTime?: string
  initialEndTime?: string
  saving?: boolean
}>(), {
  eventItem: null,
  initialDate: '',
  initialStartTime: '16:00',
  initialEndTime: '17:00',
  saving: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: CreateTimetableEventInput]
}>()

const { t } = useLocale()

const WEEKDAY_OPTIONS: ReadonlyArray<{ dow: number, label: string }> = [
  { dow: 1, label: 'Mon' },
  { dow: 2, label: 'Tue' },
  { dow: 3, label: 'Wed' },
  { dow: 4, label: 'Thu' },
  { dow: 5, label: 'Fri' },
  { dow: 6, label: 'Sat' },
  { dow: 0, label: 'Sun' },
]

const title = ref('')
const note = ref('')
const color = ref<TimetableColor>('blue')
const startTime = ref('16:00')
const endTime = ref('17:00')
const repeatMode = ref<'none' | 'weekly'>('none')
const eventDate = ref('')
const repeatDays = ref<number[]>([1])
const formError = ref('')

watch(
  [() => props.open, () => props.eventItem, () => props.initialDate, () => props.initialStartTime, () => props.initialEndTime],
  ([isOpen, item, initDate, initStart, initEnd]) => {
    if (!isOpen)
      return

    formError.value = ''
    if (item) {
      title.value = item.title
      note.value = item.note ?? ''
      color.value = item.color
      startTime.value = item.start_time.slice(0, 5)
      endTime.value = item.end_time.slice(0, 5)
      if (Array.isArray(item.repeat_days) && item.repeat_days.length > 0) {
        repeatMode.value = 'weekly'
        repeatDays.value = [...item.repeat_days]
        eventDate.value = initDate || toLocalIsoDate(new Date())
      }
      else {
        repeatMode.value = 'none'
        eventDate.value = item.event_date || initDate || toLocalIsoDate(new Date())
        repeatDays.value = [1]
      }
    }
    else {
      title.value = ''
      note.value = ''
      color.value = 'blue'
      startTime.value = initStart || '16:00'
      endTime.value = initEnd || '17:00'
      repeatMode.value = 'none'
      const fallbackDate = initDate || toLocalIsoDate(new Date())
      eventDate.value = fallbackDate
      const dt = new Date(`${fallbackDate}T00:00:00`)
      repeatDays.value = [Number.isNaN(dt.getTime()) ? 1 : dt.getDay()]
    }
  },
  { immediate: true },
)

function toggleRepeatDay(dow: number) {
  if (repeatDays.value.includes(dow)) {
    if (repeatDays.value.length === 1)
      return
    repeatDays.value = repeatDays.value.filter(d => d !== dow)
  }
  else {
    repeatDays.value = [...repeatDays.value, dow].sort((a, b) => a - b)
  }
}

function handleSubmit() {
  formError.value = ''
  const trimmedTitle = title.value.trim()
  if (!trimmedTitle) {
    formError.value = t('timetable.titleLabel')
    return
  }
  if (timeToMinutes(endTime.value) <= timeToMinutes(startTime.value)) {
    formError.value = t('timetable.timeRangeError')
    return
  }
  if (repeatMode.value === 'weekly' && repeatDays.value.length === 0) {
    formError.value = t('timetable.selectDaysError')
    return
  }

  emit('submit', {
    title: trimmedTitle,
    note: note.value.trim() || null,
    color: color.value,
    start_time: startTime.value,
    end_time: endTime.value,
    event_date: repeatMode.value === 'none' ? eventDate.value : null,
    repeat_days: repeatMode.value === 'weekly' ? [...repeatDays.value] : null,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="val => { if (!saving) emit('update:open', val) }">
    <DialogContent class="sm:max-w-md max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>
          {{ eventItem ? t('timetable.editBlock') : t('timetable.addBlock') }}
        </DialogTitle>
        <DialogDescription>
          {{ t('timetable.privateTag') }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="space-y-1.5">
          <Label for="tt-title">{{ t('timetable.titleLabel') }}</Label>
          <Input
            id="tt-title"
            v-model="title"
            :placeholder="t('timetable.titlePlaceholder')"
            maxlength="120"
            required
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label for="tt-start">{{ t('timetable.startTime') }}</Label>
            <Input
              id="tt-start"
              v-model="startTime"
              type="time"
              step="60"
              required
            />
          </div>
          <div class="space-y-1.5">
            <Label for="tt-end">{{ t('timetable.endTime') }}</Label>
            <Input
              id="tt-end"
              v-model="endTime"
              type="time"
              step="60"
              required
            />
          </div>
        </div>

        <div class="space-y-2">
          <Label>{{ t('timetable.repeatLabel') }}</Label>
          <div class="grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1">
            <button
              type="button"
              class="motion-pill pressable rounded-md px-2.5 py-1.5 text-xs font-medium"
              :class="repeatMode === 'none' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
              @click="repeatMode = 'none'"
            >
              {{ t('timetable.repeatNone') }}
            </button>
            <button
              type="button"
              class="motion-pill pressable rounded-md px-2.5 py-1.5 text-xs font-medium"
              :class="repeatMode === 'weekly' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
              @click="repeatMode = 'weekly'"
            >
              {{ t('timetable.repeatWeekly') }}
            </button>
          </div>
        </div>

        <Transition :name="repeatMode === 'weekly' ? 'slide-left' : 'slide-right'" mode="out-in">
          <div v-if="repeatMode === 'none'" key="none" class="space-y-1.5">
            <Label for="tt-date">{{ t('timetable.dateLabel') }}</Label>
            <Input
              id="tt-date"
              v-model="eventDate"
              type="date"
              required
            />
          </div>

          <div v-else key="weekly" class="space-y-1.5">
            <Label>{{ t('timetable.selectDays') }}</Label>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="day in WEEKDAY_OPTIONS"
                :key="day.dow"
                type="button"
                class="motion-pill pressable min-w-10 rounded-md border px-2.5 py-1.5 text-xs font-medium"
                :class="repeatDays.includes(day.dow)
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-background text-muted-foreground hover:text-foreground'"
                @click="toggleRepeatDay(day.dow)"
              >
                {{ day.label }}
              </button>
            </div>
          </div>
        </Transition>

        <div class="space-y-1.5">
          <Label>{{ t('timetable.colorLabel') }}</Label>
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-for="opt in TIMETABLE_COLOR_OPTIONS"
              :key="opt.value"
              type="button"
              class="motion-pill pressable size-7 rounded-full hover:scale-105"
              :class="[
                opt.swatchClass,
                color === opt.value ? 'ring-2 ring-ring ring-offset-2 ring-offset-background scale-105' : 'opacity-80',
              ]"
              :aria-label="opt.value"
              @click="color = opt.value"
            />
          </div>
        </div>

        <div class="space-y-1.5">
          <Label for="tt-note">{{ t('timetable.noteLabel') }}</Label>
          <Textarea
            id="tt-note"
            v-model="note"
            :placeholder="t('timetable.notePlaceholder')"
            rows="2"
            maxlength="500"
          />
        </div>

        <Transition name="fade-swap" mode="out-in">
          <p v-if="formError" key="error" class="text-xs font-medium text-destructive">
            {{ formError }}
          </p>
        </Transition>

        <DialogFooter class="gap-2 pt-1">
          <Button type="button" variant="outline" class="pressable" :disabled="saving" @click="emit('update:open', false)">
            {{ t('common.cancel') }}
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? t('common.saving') : t('common.save') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
