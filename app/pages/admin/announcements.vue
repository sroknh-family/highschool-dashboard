<script setup lang="ts">
import type { AnnouncementDTO, ClassDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { ANNOUNCEMENT_CATEGORIES, WEEKDAYS } from '#shared/constants/content'
import { formatClockTime } from '#shared/utils/classSchedule'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { formatDate, formatTime, formatClassLabel, announcementCategoryLabel } = useFormatters()

const {
  data: announcements,
  pending: loadingAnn,
  refresh: refreshAnn,
} = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
  key: 'admin-announcements',
})

const {
  data: schedule,
  pending: loadingSched,
  refresh: refreshSched,
} = useInstantFetch<ScheduleSlotDTO[]>('/api/schedule', {
  key: 'admin-schedule',
})

const {
  data: classes,
  refresh: refreshClasses,
} = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['announcements'], () => refreshAnn())
useLiveTopics(['schedule'], () => refreshSched())
useLiveTopics(['classes'], () => {
  void refreshClasses()
  void refreshAnn()
})

const search = ref('')
const statusFilter = ref<'all' | 'published' | 'draft' | 'pinned'>('all')
const statusOptions: ReadonlyArray<{ value: 'all' | 'published' | 'draft' | 'pinned', label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
  { value: 'pinned', label: 'Pinned' },
]
const categoryFilter = ref('all')
const classFilter = ref('all')

const showDialog = ref(false)
const editingItem = ref<AnnouncementDTO | null>(null)
const deletingAnnouncement = ref<AnnouncementDTO | null>(null)
const deletingSlot = ref<ScheduleSlotDTO | null>(null)
const deletingBusy = ref(false)

const schedWeekday = ref('2')
const schedStart = ref('18:00')
const schedEnd = ref('19:30')
const schedRoom = ref('')
const savingSched = ref(false)

function getTargetIds(item: AnnouncementDTO): string[] {
  if (item.target_class_ids?.length)
    return item.target_class_ids
  return item.class_id ? [item.class_id] : []
}

function getTargetClasses(item: AnnouncementDTO) {
  if (item.targetClasses?.length)
    return item.targetClasses
  return item.classInfo ? [item.classInfo] : []
}

const filteredAnnouncements = computed(() => {
  const list = announcements.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((item) => {
    if (statusFilter.value === 'published' && !item.published)
      return false
    if (statusFilter.value === 'draft' && item.published)
      return false
    if (statusFilter.value === 'pinned' && !item.pinned)
      return false
    if (categoryFilter.value !== 'all' && item.category !== categoryFilter.value)
      return false
    const targetIds = getTargetIds(item)
    if (classFilter.value === 'unassigned' && targetIds.length > 0)
      return false
    if (classFilter.value !== 'all' && classFilter.value !== 'unassigned' && !targetIds.includes(classFilter.value))
      return false
    if (
      q
      && !item.title.toLowerCase().includes(q)
      && !item.body.toLowerCase().includes(q)
      && !(item.classInfo?.subject || '').toLowerCase().includes(q)
      && !(item.classInfo?.grade || '').toLowerCase().includes(q)
      && !getTargetClasses(item).some(cls =>
        (cls.group_name || '').toLowerCase().includes(q)
        || cls.subject.toLowerCase().includes(q)
        || (cls.grade || '').toLowerCase().includes(q),
      )
    ) {
      return false
    }
    return true
  })
})

function openCreate() {
  editingItem.value = null
  showDialog.value = true
}

function openEdit(item: AnnouncementDTO) {
  editingItem.value = item
  showDialog.value = true
}

function sortAnnouncements(list: AnnouncementDTO[]): AnnouncementDTO[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned)
      return a.pinned ? -1 : 1
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  })
}

async function togglePin(item: AnnouncementDTO) {
  markLocalMutation()
  const snapshot = announcements.value ? [...announcements.value] : null
  if (announcements.value) {
    announcements.value = sortAnnouncements(
      announcements.value.map(a => (a.id === item.id ? { ...a, pinned: !item.pinned } : a)),
    )
  }
  try {
    await $fetch(`/api/announcements/${item.id}`, {
      method: 'PATCH',
      body: { pinned: !item.pinned },
    })
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('student-announcements')
    notifyLiveChange(['announcements'])
  }
  catch (err: any) {
    if (snapshot)
      announcements.value = snapshot
    toast.error(err?.data?.message || 'Failed to update pin')
  }
}

async function togglePublished(item: AnnouncementDTO) {
  markLocalMutation()
  const snapshot = announcements.value ? [...announcements.value] : null
  if (announcements.value) {
    announcements.value = announcements.value.map(a =>
      a.id === item.id ? { ...a, published: !item.published } : a,
    )
  }
  try {
    await $fetch(`/api/announcements/${item.id}`, {
      method: 'PATCH',
      body: { published: !item.published },
    })
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('student-announcements')
    notifyLiveChange(['announcements'])
  }
  catch (err: any) {
    if (snapshot)
      announcements.value = snapshot
    toast.error(err?.data?.message || 'Failed to update visibility')
  }
}

function requestDeleteAnnouncement(item: AnnouncementDTO) {
  deletingAnnouncement.value = item
}

async function confirmDeleteAnnouncement() {
  const item = deletingAnnouncement.value
  if (!item)
    return
  markLocalMutation()
  deletingBusy.value = true
  const snapshot = announcements.value ? [...announcements.value] : null
  if (announcements.value) {
    announcements.value = announcements.value.filter(a => a.id !== item.id)
  }
  try {
    await $fetch(`/api/announcements/${item.id}`, { method: 'DELETE' })
    deletingAnnouncement.value = null
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('student-announcements')
    notifyLiveChange(['announcements'])
    toast.success('Announcement deleted')
  }
  catch (err: any) {
    if (snapshot)
      announcements.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete announcement')
  }
  finally {
    deletingBusy.value = false
  }
}

async function addScheduleSlot() {
  markLocalMutation()
  savingSched.value = true
  try {
    await $fetch('/api/schedule', {
      method: 'POST',
      body: {
        weekday: Number(schedWeekday.value),
        start_time: schedStart.value,
        end_time: schedEnd.value,
        room: schedRoom.value.trim() || null,
      },
    })
    schedRoom.value = ''
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('student-schedule')
    notifyLiveChange(['schedule'])
    toast.success('Schedule slot added')
    await refreshSched()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to add schedule slot')
  }
  finally {
    savingSched.value = false
  }
}

function requestDeleteScheduleSlot(slot: ScheduleSlotDTO) {
  deletingSlot.value = slot
}

async function confirmDeleteScheduleSlot() {
  const slot = deletingSlot.value
  if (!slot)
    return
  markLocalMutation()
  deletingBusy.value = true
  const snapshot = schedule.value ? [...schedule.value] : null
  if (schedule.value) {
    schedule.value = schedule.value.filter(s => s.id !== slot.id)
  }
  try {
    await $fetch(`/api/schedule/${slot.id}`, { method: 'DELETE' })
    deletingSlot.value = null
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('student-schedule')
    notifyLiveChange(['schedule'])
    toast.success('Schedule slot removed')
  }
  catch (err: any) {
    if (snapshot)
      schedule.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete schedule slot')
  }
  finally {
    deletingBusy.value = false
  }
}

function handleAnnouncementSaved() {
  invalidateFetchCache('admin-summary')
  invalidateFetchCache('student-announcements')
  notifyLiveChange(['announcements'])
  void refreshAnn()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      title="Announcements & Schedule"
      description="Publish notices, manage drafts, and maintain the weekly class schedule."
    >
      <template #actions>
        <Button class="pressable" @click="openCreate">
          <Icon name="i-lucide-plus" class="mr-2 size-4" />
          New Announcement
        </Button>
      </template>
    </MotionPageHeader>

    <div class="grid gap-6 lg:grid-cols-3">
      <MotionReveal :delay="60" class="space-y-4 lg:col-span-2">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Input
            v-model="search"
            placeholder="Search announcements..."
            class="sm:max-w-xs"
          />
          <div class="flex flex-wrap items-center gap-2">
            <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
            <Select v-model="categoryFilter">
              <SelectTrigger class="h-8 w-36 text-xs">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  All categories
                </SelectItem>
                <SelectItem v-for="cat in ANNOUNCEMENT_CATEGORIES" :key="cat.value" :value="cat.value">
                  {{ cat.label }}
                </SelectItem>
              </SelectContent>
            </Select>
            <Select v-if="(classes?.length ?? 0) > 0" v-model="classFilter">
              <SelectTrigger class="h-8 w-44 text-xs">
                <SelectValue placeholder="All Classes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  All Classes
                </SelectItem>
                <SelectItem v-for="cls in classes" :key="cls.id" :value="cls.id">
                  {{ formatClassLabel(cls) }}
                </SelectItem>
                <SelectItem value="unassigned">
                  General (All Students)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Transition name="tab-swap" mode="out-in">
          <MotionCardSkeleton v-if="loadingAnn && !announcements" key="loading" :count="2" />

          <TransitionGroup v-else :key="statusFilter" name="list" tag="div" class="space-y-4">
            <Card v-for="item in filteredAnnouncements" :key="item.id" class="motion-card">
              <CardHeader class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <Badge v-if="item.pinned" variant="default">
                      Pinned
                    </Badge>
                    <Badge v-for="cls in getTargetClasses(item)" :key="cls.id" variant="outline">
                      {{ formatClassLabel(cls) }}
                    </Badge>
                    <Badge variant="secondary">
                      {{ announcementCategoryLabel(item.category) }}
                    </Badge>
                    <Badge v-if="!item.published" variant="outline">
                      Draft
                    </Badge>
                    <Badge v-if="item.event_date && item.start_time && item.end_time" variant="outline" class="gap-1">
                      <Icon name="i-lucide-calendar-clock" class="size-3" />
                      {{ item.event_date }} · {{ formatClockTime(item.start_time) }} – {{ formatClockTime(item.end_time) }}
                    </Badge>
                    <span class="text-xs text-muted-foreground">{{ formatDate(item.created_at) }}</span>
                  </div>
                  <CardTitle class="text-lg">
                    {{ item.title }}
                  </CardTitle>
                </div>
                <div class="flex flex-wrap gap-1">
                  <Button variant="outline" size="sm" class="pressable" @click="togglePin(item)">
                    {{ item.pinned ? 'Unpin' : 'Pin' }}
                  </Button>
                  <Button variant="outline" size="sm" class="pressable" @click="togglePublished(item)">
                    {{ item.published ? 'Hide' : 'Publish' }}
                  </Button>
                  <Button variant="ghost" size="sm" class="pressable" @click="openEdit(item)">
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" class="pressable text-destructive" @click="requestDeleteAnnouncement(item)">
                    Delete
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <p class="whitespace-pre-line text-sm text-muted-foreground">
                  {{ item.body }}
                </p>
              </CardContent>
            </Card>

            <MotionEmptyState
              v-if="filteredAnnouncements.length === 0"
              key="empty-announcements"
              illustration="empty-announcements"
              card
              :description="search || statusFilter !== 'all' || categoryFilter !== 'all' || classFilter !== 'all' ? 'No announcements match your filter.' : 'No announcements yet.'"
            />
          </TransitionGroup>
        </Transition>
      </MotionReveal>

      <MotionReveal :delay="120" class="h-fit">
        <Card class="motion-card">
          <CardHeader>
            <CardTitle>Weekly Schedule</CardTitle>
            <CardDescription>Regular meeting times</CardDescription>
          </CardHeader>
          <CardContent class="space-y-4">
            <Transition name="fade-swap" mode="out-in">
              <div v-if="loadingSched && !schedule" key="sched-loading" class="space-y-2">
                <Skeleton class="h-14 w-full rounded-lg" />
                <Skeleton class="h-14 w-full rounded-lg" />
              </div>
              <TransitionGroup v-else key="sched-list" name="list" tag="div" class="space-y-2">
                <div
                  v-for="slot in (schedule ?? [])"
                  :key="slot.id"
                  class="motion-card flex items-center justify-between gap-2 rounded-lg border p-3"
                >
                  <div>
                    <p class="font-medium">
                      {{ WEEKDAYS[slot.weekday] || 'Day' }}
                    </p>
                    <p class="text-xs text-muted-foreground">
                      {{ formatTime(slot.start_time) }} – {{ formatTime(slot.end_time) }}
                    </p>
                  </div>
                  <div class="flex items-center gap-2">
                    <Badge v-if="slot.room" variant="outline">
                      {{ slot.room }}
                    </Badge>
                    <Button variant="ghost" size="icon" class="pressable size-8 text-destructive" @click="requestDeleteScheduleSlot(slot)">
                      <Icon name="i-lucide-trash-2" class="size-4" />
                    </Button>
                  </div>
                </div>
                <p v-if="(schedule?.length ?? 0) === 0" key="empty-schedule" class="text-sm text-muted-foreground">
                  No schedule slots yet.
                </p>
              </TransitionGroup>
            </Transition>

            <Separator />

            <form class="space-y-3" @submit.prevent="addScheduleSlot">
              <div class="space-y-1.5">
                <Label>Day</Label>
                <Select v-model="schedWeekday">
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem v-for="(day, idx) in WEEKDAYS" :key="idx" :value="String(idx)">
                      {{ day }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div class="space-y-1.5">
                  <Label for="sched-start">Start</Label>
                  <Input id="sched-start" v-model="schedStart" type="time" required />
                </div>
                <div class="space-y-1.5">
                  <Label for="sched-end">End</Label>
                  <Input id="sched-end" v-model="schedEnd" type="time" required />
                </div>
              </div>
              <div class="space-y-1.5">
                <Label for="sched-room">Room (optional)</Label>
                <Input id="sched-room" v-model="schedRoom" placeholder="e.g. Room 204" />
              </div>
              <Button type="submit" variant="outline" class="pressable w-full" :disabled="savingSched">
                {{ savingSched ? 'Adding...' : 'Add Schedule Slot' }}
              </Button>
            </form>
          </CardContent>
        </Card>
      </MotionReveal>
    </div>

    <ContentAnnouncementDialog
      v-model:open="showDialog"
      :announcement="editingItem"
      :classes="classes ?? []"
      @saved="handleAnnouncementSaved()"
    />

    <Dialog :open="Boolean(deletingAnnouncement)" @update:open="val => { if (!val && !deletingBusy) deletingAnnouncement = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete Announcement?</DialogTitle>
          <DialogDescription>
            Permanently remove <strong>{{ deletingAnnouncement?.title }}</strong>? Students will no longer see this notice.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deletingBusy" @click="deletingAnnouncement = null">
            Cancel
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deletingBusy" @click="confirmDeleteAnnouncement">
            {{ deletingBusy ? 'Deleting...' : 'Delete Notice' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(deletingSlot)" @update:open="val => { if (!val && !deletingBusy) deletingSlot = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove Schedule Slot?</DialogTitle>
          <DialogDescription>
            Remove <strong>{{ deletingSlot ? `${WEEKDAYS[deletingSlot.weekday] || 'Day'} ${formatTime(deletingSlot.start_time)}–${formatTime(deletingSlot.end_time)}` : '' }}</strong> from the weekly teaching schedule?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deletingBusy" @click="deletingSlot = null">
            Cancel
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deletingBusy" @click="confirmDeleteScheduleSlot">
            {{ deletingBusy ? 'Removing...' : 'Remove Slot' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
