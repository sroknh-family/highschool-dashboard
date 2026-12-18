<script setup lang="ts">
import type { AnnouncementCategory, AnnouncementDTO, ClassDTO } from '#shared/types/domain'
import { ANNOUNCEMENT_CATEGORIES } from '#shared/constants/content'
import { timeToMinutes, toLocalIsoDate } from '#shared/utils/timetable'
import { toast } from 'vue-sonner'

const props = withDefaults(defineProps<{
  open: boolean
  announcement?: AnnouncementDTO | null
  classes?: ClassDTO[]
  initialDate?: string
  initialStartTime?: string
  initialEndTime?: string
  defaultPinToTimetable?: boolean
}>(), {
  announcement: null,
  classes: () => [],
  initialDate: '',
  initialStartTime: '16:00',
  initialEndTime: '17:00',
  defaultPinToTimetable: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'saved': []
}>()

const { t } = useLocale()
const { formatClassLabel } = useFormatters()
const title = ref('')
const body = ref('')
const category = ref<AnnouncementCategory>('general')
const audienceMode = ref<'all' | 'classes'>('all')
const selectedClassIds = ref<string[]>([])
const audienceError = ref('')
const pinned = ref(false)
const published = ref(true)
const pinToTimetable = ref(false)
const eventDate = ref('')
const startTime = ref('16:00')
const endTime = ref('17:00')
const scheduleError = ref('')
const saving = ref(false)

const isEditing = computed(() => Boolean(props.announcement))
const availableClasses = computed(() => {
  const existingIds = new Set(
    props.announcement?.target_class_ids?.length
      ? props.announcement.target_class_ids
      : props.announcement?.class_id
        ? [props.announcement.class_id]
        : [],
  )
  return (props.classes ?? []).filter(c => c.active || existingIds.has(c.id))
})

function toggleTargetClass(id: string, checked?: boolean) {
  audienceError.value = ''
  const next = new Set(selectedClassIds.value)
  const shouldAdd = checked ?? !next.has(id)
  if (shouldAdd)
    next.add(id)
  else
    next.delete(id)
  selectedClassIds.value = [...next]
}

watch(() => [props.open, props.announcement, props.initialDate, props.initialStartTime, props.initialEndTime, props.defaultPinToTimetable] as const, ([isOpen, ann, initDate, initStart, initEnd, defaultPin]) => {
  if (!isOpen)
    return
  scheduleError.value = ''
  audienceError.value = ''
  if (ann) {
    title.value = ann.title
    body.value = ann.body
    category.value = ann.category || 'general'
    const ids = ann.target_class_ids?.length
      ? ann.target_class_ids
      : ann.class_id
        ? [ann.class_id]
        : []
    const validClassIds = new Set(availableClasses.value.map(c => c.id))
    const filteredIds = ids.filter(id => validClassIds.has(id))
    audienceMode.value = filteredIds.length > 0 ? 'classes' : 'all'
    selectedClassIds.value = filteredIds
    pinned.value = ann.pinned
    published.value = ann.published
    const hasSchedule = Boolean(ann.event_date && ann.start_time && ann.end_time)
    pinToTimetable.value = hasSchedule
    eventDate.value = ann.event_date || initDate || toLocalIsoDate(new Date())
    startTime.value = ann.start_time?.slice(0, 5) || initStart || '16:00'
    endTime.value = ann.end_time?.slice(0, 5) || initEnd || '17:00'
  }
  else {
    title.value = ''
    body.value = ''
    category.value = defaultPin ? 'schedule' : 'general'
    audienceMode.value = 'all'
    selectedClassIds.value = []
    pinned.value = false
    published.value = true
    pinToTimetable.value = Boolean(defaultPin)
    eventDate.value = initDate || toLocalIsoDate(new Date())
    startTime.value = initStart || '16:00'
    endTime.value = initEnd || '17:00'
  }
}, { immediate: true })

async function handleSave() {
  scheduleError.value = ''
  audienceError.value = ''
  if (!title.value.trim() || !body.value.trim())
    return

  if (audienceMode.value === 'classes' && selectedClassIds.value.length === 0) {
    audienceError.value = t('timetable.noClassesSelectedError')
    return
  }

  if (pinToTimetable.value && timeToMinutes(endTime.value) <= timeToMinutes(startTime.value)) {
    scheduleError.value = t('timetable.timeRangeError')
    return
  }

  markLocalMutation(['announcements'])
  saving.value = true
  try {
    const targetIds = audienceMode.value === 'classes' ? [...selectedClassIds.value] : []
    const payload = {
      title: title.value.trim(),
      body: body.value.trim(),
      category: category.value,
      class_id: targetIds.length === 1 ? targetIds[0]! : null,
      target_class_ids: targetIds.length > 0 ? targetIds : null,
      pinned: pinned.value,
      published: published.value,
      event_date: pinToTimetable.value ? eventDate.value : null,
      start_time: pinToTimetable.value ? startTime.value : null,
      end_time: pinToTimetable.value ? endTime.value : null,
    }

    if (props.announcement) {
      await $fetch(`/api/announcements/${props.announcement.id}`, {
        method: 'PATCH',
        body: payload,
      })
      toast.success('Announcement updated')
    }
    else {
      await $fetch('/api/announcements', {
        method: 'POST',
        body: payload,
      })
      toast.success(published.value ? 'Announcement published' : 'Draft saved')
    }

    emit('update:open', false)
    emit('saved')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save announcement')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="val => emit('update:open', val)">
    <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Edit Announcement' : 'New Announcement' }}</DialogTitle>
        <DialogDescription>
          Choose who sees this notice, optionally pin a time block to the calendar, or save as a draft.
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div class="grid gap-3 sm:grid-cols-3">
          <div class="space-y-1.5 sm:col-span-2">
            <Label for="ann-title">Title</Label>
            <Input id="ann-title" v-model="title" placeholder="Announcement title" required />
          </div>

          <div class="space-y-1.5">
            <Label for="ann-cat">Category</Label>
            <Select v-model="category">
              <SelectTrigger id="ann-cat">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="cat in ANNOUNCEMENT_CATEGORIES" :key="cat.value" :value="cat.value">
                  {{ cat.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div class="rounded-lg border bg-muted/20 p-3">
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <Label class="text-xs font-medium">{{ t('timetable.audienceLabel') }}</Label>
              <Transition name="fade-swap" mode="out-in">
                <Badge
                  v-if="audienceMode === 'classes' && selectedClassIds.length"
                  :key="selectedClassIds.length"
                  variant="secondary"
                  class="text-[11px]"
                >
                  {{ t('timetable.selectedClassesCount', { count: selectedClassIds.length }) }}
                </Badge>
              </Transition>
            </div>

            <div class="grid grid-cols-2 gap-1.5 rounded-md border bg-background p-1">
              <Button
                type="button"
                size="sm"
                :variant="audienceMode === 'all' ? 'default' : 'ghost'"
                class="motion-pill pressable h-8 text-xs"
                @click="audienceMode = 'all'; audienceError = ''"
              >
                <Icon name="i-lucide-users" class="mr-1.5 size-3.5" />
                {{ t('timetable.allStudentsTag') }}
              </Button>
              <Button
                type="button"
                size="sm"
                :variant="audienceMode === 'classes' ? 'default' : 'ghost'"
                class="motion-pill pressable h-8 text-xs"
                @click="audienceMode = 'classes'; audienceError = ''"
              >
                <Icon name="i-lucide-book-open-check" class="mr-1.5 size-3.5" />
                {{ t('timetable.chooseClasses') }}
              </Button>
            </div>
          </div>

          <MotionSmoothCollapse :open="audienceMode === 'classes'" :inert="audienceMode !== 'classes'">
            <div class="space-y-2 pt-2">
              <p class="text-[11px] text-muted-foreground">
                {{ t('timetable.chooseClassesHint') }}
              </p>
              <div class="grid max-h-36 gap-1.5 overflow-y-auto rounded-md border bg-background p-2 sm:grid-cols-2">
                <label
                  v-for="cls in availableClasses"
                  :key="cls.id"
                  class="motion-row flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors"
                  :class="selectedClassIds.includes(cls.id) ? 'border-primary/50 bg-primary/5' : 'border-border/70'"
                >
                  <Checkbox
                    :model-value="selectedClassIds.includes(cls.id)"
                    class="mt-0.5"
                    @update:model-value="val => toggleTargetClass(cls.id, Boolean(val))"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">{{ formatClassLabel(cls) }}</span>
                    <span class="block truncate text-[11px] text-muted-foreground">{{ cls.schedule_time || cls.teacher_name }}</span>
                  </span>
                </label>
              </div>
              <MotionSmoothCollapse :open="Boolean(audienceError)" :inert="!audienceError">
                <p class="text-xs font-medium text-destructive">
                  {{ audienceError }}
                </p>
              </MotionSmoothCollapse>
            </div>
          </MotionSmoothCollapse>
        </div>

        <div class="space-y-2">
          <Label for="ann-body">Message</Label>
          <Textarea id="ann-body" v-model="body" placeholder="Write message for students..." rows="4" required />
        </div>

        <div class="rounded-lg border bg-muted/25 p-3">
          <div class="space-y-1.5">
            <label class="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <Checkbox v-model="pinToTimetable" />
              <span>{{ t('timetable.pinToTimetable') }}</span>
            </label>
            <p class="text-[11px] text-muted-foreground">
              {{ t('timetable.scheduleActivityHint') }}
            </p>
          </div>
          <MotionSmoothCollapse :open="pinToTimetable" :inert="!pinToTimetable">
            <div class="grid gap-2.5 pt-3 sm:grid-cols-3">
              <div class="space-y-1">
                <Label for="ann-date" class="text-xs">{{ t('timetable.dateLabel') }}</Label>
                <Input id="ann-date" v-model="eventDate" type="date" :required="pinToTimetable" :disabled="!pinToTimetable" />
              </div>
              <div class="space-y-1">
                <Label for="ann-start" class="text-xs">{{ t('timetable.startTime') }}</Label>
                <Input id="ann-start" v-model="startTime" type="time" step="60" :required="pinToTimetable" :disabled="!pinToTimetable" />
              </div>
              <div class="space-y-1">
                <Label for="ann-end" class="text-xs">{{ t('timetable.endTime') }}</Label>
                <Input id="ann-end" v-model="endTime" type="time" step="60" :required="pinToTimetable" :disabled="!pinToTimetable" />
              </div>
            </div>
          </MotionSmoothCollapse>
          <MotionSmoothCollapse :open="Boolean(scheduleError)" :inert="!scheduleError">
            <p class="pt-2 text-xs font-medium text-destructive">
              {{ scheduleError }}
            </p>
          </MotionSmoothCollapse>
        </div>

        <div class="flex flex-wrap gap-6 pt-1">
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox v-model="pinned" />
            Pin to top
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox v-model="published" />
            Published (visible to students)
          </label>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="emit('update:open', false)">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Announcement' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
