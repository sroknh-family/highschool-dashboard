<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

interface AnnouncementRow {
  id: string
  title: string
  body: string
  pinned: boolean
  published: boolean
  created_at: string
}

interface ScheduleRow {
  id: string
  weekday: number
  start_time: string
  end_time: string
  room: string | null
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const {
  data: announcements,
  pending: loadingAnn,
  refresh: refreshAnn,
} = await useFetch<AnnouncementRow[]>('/api/announcements')

const {
  data: schedule,
  pending: loadingSched,
  refresh: refreshSched,
} = await useFetch<ScheduleRow[]>('/api/schedule')

const newTitle = ref('')
const newBody = ref('')
const newPinned = ref(false)
const savingAnn = ref(false)

const editingItem = ref<AnnouncementRow | null>(null)
const editTitle = ref('')
const editBody = ref('')

const schedWeekday = ref('2')
const schedStart = ref('18:00')
const schedEnd = ref('19:30')
const schedRoom = ref('')
const savingSched = ref(false)

async function createAnnouncement() {
  if (!newTitle.value.trim() || !newBody.value.trim())
    return
  savingAnn.value = true
  try {
    await $fetch('/api/announcements', {
      method: 'POST',
      body: {
        title: newTitle.value.trim(),
        body: newBody.value.trim(),
        pinned: newPinned.value,
        published: true,
      },
    })
    newTitle.value = ''
    newBody.value = ''
    newPinned.value = false
    toast.success('Announcement published')
    await refreshAnn()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to publish announcement')
  }
  finally {
    savingAnn.value = false
  }
}

function openEdit(item: AnnouncementRow) {
  editingItem.value = item
  editTitle.value = item.title
  editBody.value = item.body
}

async function saveEdit() {
  if (!editingItem.value || !editTitle.value.trim() || !editBody.value.trim())
    return
  savingAnn.value = true
  try {
    await $fetch(`/api/announcements/${editingItem.value.id}`, {
      method: 'PATCH',
      body: {
        title: editTitle.value.trim(),
        body: editBody.value.trim(),
      },
    })
    editingItem.value = null
    toast.success('Announcement updated')
    await refreshAnn()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update announcement')
  }
  finally {
    savingAnn.value = false
  }
}

async function togglePin(item: AnnouncementRow) {
  try {
    await $fetch(`/api/announcements/${item.id}`, {
      method: 'PATCH',
      body: { pinned: !item.pinned },
    })
    await refreshAnn()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update pin')
  }
}

async function togglePublished(item: AnnouncementRow) {
  try {
    await $fetch(`/api/announcements/${item.id}`, {
      method: 'PATCH',
      body: { published: !item.published },
    })
    await refreshAnn()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update visibility')
  }
}

async function deleteAnnouncement(item: AnnouncementRow) {
  try {
    await $fetch(`/api/announcements/${item.id}`, { method: 'DELETE' })
    toast.success('Announcement deleted')
    await refreshAnn()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete announcement')
  }
}

async function addScheduleSlot() {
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

async function deleteScheduleSlot(id: string) {
  try {
    await $fetch(`/api/schedule/${id}`, { method: 'DELETE' })
    toast.success('Schedule slot removed')
    await refreshSched()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete schedule slot')
  }
}

function formatTime(t: string) {
  return t.slice(0, 5)
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div>
      <h1 class="text-2xl font-bold tracking-tight">
        Announcements & Schedule
      </h1>
      <p class="text-sm text-muted-foreground">
        Post updates for students and maintain the weekly class schedule.
      </p>
    </div>

    <div class="grid gap-6 lg:grid-cols-3">
      <div class="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>New Announcement</CardTitle>
          </CardHeader>
          <CardContent>
            <form class="space-y-3" @submit.prevent="createAnnouncement">
              <Input v-model="newTitle" placeholder="Announcement title" required />
              <Textarea v-model="newBody" placeholder="Write message for students..." rows="3" required />
              <div class="flex flex-wrap items-center justify-between gap-3">
                <label class="flex items-center gap-2 text-sm">
                  <Checkbox v-model="newPinned" />
                  Pin to top
                </label>
                <Button type="submit" :disabled="savingAnn">
                  {{ savingAnn ? 'Publishing...' : 'Publish Announcement' }}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div v-if="loadingAnn" class="space-y-3">
          <Skeleton class="h-32 w-full" />
        </div>

        <Card v-for="item in (announcements ?? [])" v-else :key="item.id">
          <CardHeader class="flex flex-row items-start justify-between gap-4">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <Badge v-if="item.pinned" variant="secondary">
                  Pinned
                </Badge>
                <Badge v-if="!item.published" variant="outline">
                  Draft
                </Badge>
                <span class="text-xs text-muted-foreground">{{ formatDate(item.created_at) }}</span>
              </div>
              <CardTitle class="text-lg">
                {{ item.title }}
              </CardTitle>
            </div>
            <div class="flex flex-wrap gap-1">
              <Button variant="outline" size="sm" @click="togglePin(item)">
                {{ item.pinned ? 'Unpin' : 'Pin' }}
              </Button>
              <Button variant="outline" size="sm" @click="togglePublished(item)">
                {{ item.published ? 'Hide' : 'Publish' }}
              </Button>
              <Button variant="ghost" size="sm" @click="openEdit(item)">
                Edit
              </Button>
              <Button variant="ghost" size="sm" class="text-destructive" @click="deleteAnnouncement(item)">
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

        <Card v-if="!loadingAnn && (announcements?.length ?? 0) === 0">
          <CardContent class="py-8 text-center text-sm text-muted-foreground">
            No announcements yet.
          </CardContent>
        </Card>
      </div>

      <Card class="h-fit">
        <CardHeader>
          <CardTitle>Weekly Schedule</CardTitle>
          <CardDescription>Regular meeting times</CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div v-if="loadingSched" class="text-sm text-muted-foreground">
            Loading schedule...
          </div>
          <div v-else class="space-y-2">
            <div
              v-for="slot in (schedule ?? [])"
              :key="slot.id"
              class="flex items-center justify-between gap-2 rounded-lg border p-3"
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
                <Button variant="ghost" size="icon" class="size-8 text-destructive" @click="deleteScheduleSlot(slot.id)">
                  <Icon name="i-lucide-trash-2" class="size-4" />
                </Button>
              </div>
            </div>
            <p v-if="(schedule?.length ?? 0) === 0" class="text-sm text-muted-foreground">
              No schedule slots yet.
            </p>
          </div>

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
            <Button type="submit" variant="outline" class="w-full" :disabled="savingSched">
              {{ savingSched ? 'Adding...' : 'Add Schedule Slot' }}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>

    <Dialog :open="Boolean(editingItem)" @update:open="val => { if (!val) editingItem = null }">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Announcement</DialogTitle>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="saveEdit">
          <div class="space-y-2">
            <Label for="edit-ann-title">Title</Label>
            <Input id="edit-ann-title" v-model="editTitle" required />
          </div>
          <div class="space-y-2">
            <Label for="edit-ann-body">Body</Label>
            <Textarea id="edit-ann-body" v-model="editBody" rows="4" required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="editingItem = null">
              Cancel
            </Button>
            <Button type="submit" :disabled="savingAnn">
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
