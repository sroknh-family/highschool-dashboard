<script setup lang="ts">
import type { UpsertClassOverrideInput } from '#shared/schemas/timetable'
import type { ClassOverrideStatus, ClassSessionOverrideDTO, TimetableOccurrence } from '#shared/types/domain'
import { timeToMinutes, toLocalIsoDate } from '#shared/utils/timetable'

const props = withDefaults(defineProps<{
  open: boolean
  occurrence?: TimetableOccurrence | null
  overrideItem?: ClassSessionOverrideDTO | null
  defaultStatus?: ClassOverrideStatus
  saving?: boolean
}>(), {
  occurrence: null,
  overrideItem: null,
  defaultStatus: undefined,
  saving: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: UpsertClassOverrideInput]
  'restore': [overrideId: string]
}>()

const { t } = useLocale()

const status = ref<ClassOverrideStatus>('cancelled')
const reason = ref('')
const makeupDate = ref('')
const makeupStartTime = ref('16:00')
const makeupEndTime = ref('17:00')
const notifyAnnouncement = ref(true)
const formError = ref('')

const existingOverride = computed(() => props.overrideItem ?? props.occurrence?.override ?? null)
const targetClassId = computed(() => props.overrideItem?.class_id ?? props.occurrence?.classItem?.id ?? '')
const targetOriginalDate = computed(() => props.overrideItem?.original_date ?? props.occurrence?.originalDate ?? props.occurrence?.date ?? '')
const classTitle = computed(() => {
  if (props.occurrence?.title)
    return props.occurrence.title
  const info = props.overrideItem?.classInfo
  if (info)
    return [info.subject, info.grade, info.group_name].filter(Boolean).join(' · ')
  return ''
})

watch(
  [() => props.open, () => props.occurrence, () => props.overrideItem],
  ([isOpen]) => {
    if (!isOpen)
      return

    formError.value = ''
    const existing = existingOverride.value
    if (existing) {
      status.value = props.defaultStatus ?? existing.status
      reason.value = existing.reason ?? ''
      makeupDate.value = existing.makeup_date || existing.original_date || toLocalIsoDate(new Date())
      makeupStartTime.value = existing.makeup_start_time?.slice(0, 5) || props.occurrence?.startTime || '16:00'
      makeupEndTime.value = existing.makeup_end_time?.slice(0, 5) || props.occurrence?.endTime || '17:00'
      notifyAnnouncement.value = true
    }
    else {
      status.value = 'cancelled'
      reason.value = ''
      makeupDate.value = props.occurrence?.date || toLocalIsoDate(new Date())
      makeupStartTime.value = props.occurrence?.startTime || '16:00'
      makeupEndTime.value = props.occurrence?.endTime || '17:00'
      notifyAnnouncement.value = true
    }
  },
  { immediate: true },
)

function handleSubmit() {
  formError.value = ''
  if (!targetClassId.value || !targetOriginalDate.value)
    return

  if (status.value === 'rescheduled') {
    if (!makeupDate.value) {
      formError.value = t('timetable.makeupDate')
      return
    }
    if (timeToMinutes(makeupEndTime.value) <= timeToMinutes(makeupStartTime.value)) {
      formError.value = t('timetable.timeRangeError')
      return
    }
  }

  emit('submit', {
    class_id: targetClassId.value,
    original_date: targetOriginalDate.value,
    status: status.value,
    reason: reason.value.trim() || null,
    makeup_date: status.value === 'rescheduled' ? makeupDate.value : null,
    makeup_start_time: status.value === 'rescheduled' ? makeupStartTime.value : null,
    makeup_end_time: status.value === 'rescheduled' ? makeupEndTime.value : null,
    notify_announcement: notifyAnnouncement.value,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="val => { if (!saving) emit('update:open', val) }">
    <DialogContent class="sm:max-w-md max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{{ t('timetable.cancelOrMakeup') }}</DialogTitle>
        <DialogDescription>
          {{ classTitle }} · {{ t('timetable.originalDate') }}: {{ targetOriginalDate }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1">
          <button
            type="button"
            class="motion-pill pressable rounded-md px-2.5 py-2 text-xs font-medium"
            :class="status === 'cancelled' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
            @click="status = 'cancelled'"
          >
            {{ t('timetable.cancelOnlyMode') }}
          </button>
          <button
            type="button"
            class="motion-pill pressable rounded-md px-2.5 py-2 text-xs font-medium"
            :class="status === 'rescheduled' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
            @click="status = 'rescheduled'"
          >
            {{ t('timetable.rescheduleMode') }}
          </button>
        </div>

        <MotionSmoothCollapse :open="status === 'rescheduled'" class="!mt-0">
          <div class="pt-4">
            <div class="space-y-3 rounded-lg border bg-muted/25 p-3">
              <div class="space-y-1.5">
                <Label for="ov-date">{{ t('timetable.makeupDate') }}</Label>
                <Input id="ov-date" v-model="makeupDate" type="date" :disabled="status !== 'rescheduled'" :required="status === 'rescheduled'" />
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div class="space-y-1.5">
                  <Label for="ov-start">{{ t('timetable.startTime') }}</Label>
                  <Input id="ov-start" v-model="makeupStartTime" type="time" step="60" :disabled="status !== 'rescheduled'" :required="status === 'rescheduled'" />
                </div>
                <div class="space-y-1.5">
                  <Label for="ov-end">{{ t('timetable.endTime') }}</Label>
                  <Input id="ov-end" v-model="makeupEndTime" type="time" step="60" :disabled="status !== 'rescheduled'" :required="status === 'rescheduled'" />
                </div>
              </div>
            </div>
          </div>
        </MotionSmoothCollapse>

        <div class="space-y-1.5">
          <Label for="ov-reason">{{ t('timetable.reasonLabel') }}</Label>
          <Textarea
            id="ov-reason"
            v-model="reason"
            :placeholder="t('timetable.reasonPlaceholder')"
            rows="2"
            maxlength="300"
          />
        </div>

        <label class="motion-row -mx-2 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium">
          <Checkbox v-model="notifyAnnouncement" />
          <span>{{ t('timetable.notifyStudentsToggle') }}</span>
        </label>

        <Transition name="fade-swap" mode="out-in">
          <p v-if="formError" key="error" class="text-xs font-medium text-destructive">
            {{ formError }}
          </p>
        </Transition>

        <DialogFooter class="flex-wrap gap-2 pt-1">
          <Button
            v-if="existingOverride"
            type="button"
            variant="outline"
            class="pressable mr-auto text-emerald-700 dark:text-emerald-400"
            :disabled="saving"
            @click="emit('restore', existingOverride.id)"
          >
            {{ t('timetable.restoreClass') }}
          </Button>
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
