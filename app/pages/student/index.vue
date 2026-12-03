<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  layout: 'student',
  middleware: 'auth',
})

interface AnnouncementRow {
  id: string
  title: string
  body: string
  pinned: boolean
  created_at: string
}

interface DocumentRow {
  id: string
  title: string
  description: string | null
  size_bytes: number | null
  created_at: string
}

interface ScheduleRow {
  id: string
  weekday: number
  start_time: string
  end_time: string
  room: string | null
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const { data: announcements, pending: loadingAnn } = await useFetch<AnnouncementRow[]>('/api/announcements')
const { data: documents, pending: loadingDocs } = await useFetch<DocumentRow[]>('/api/documents')
const { data: schedule } = await useFetch<ScheduleRow[]>('/api/schedule')

const latestAnnouncement = computed(() => announcements.value?.[0] ?? null)
const downloadingId = ref<string | null>(null)

async function downloadDoc(doc: DocumentRow) {
  downloadingId.value = doc.id
  try {
    const res = await $fetch<{ url: string }>(`/api/documents/${doc.id}/download`)
    window.open(res.url, '_blank', 'noopener,noreferrer')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to download document')
  }
  finally {
    downloadingId.value = null
  }
}

function formatBytes(bytes: number | null) {
  if (!bytes)
    return 'File'
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <section v-if="loadingAnn">
      <Skeleton class="h-36 w-full rounded-xl" />
    </section>

    <section v-else-if="latestAnnouncement">
      <Card class="border-primary/30 bg-primary/5">
        <CardHeader class="space-y-1 pb-2">
          <div class="flex items-center justify-between gap-2">
            <Badge variant="default">
              {{ latestAnnouncement.pinned ? 'Pinned Announcement' : 'Latest Announcement' }}
            </Badge>
            <span class="text-xs text-muted-foreground">
              {{ formatDate(latestAnnouncement.created_at) }}
            </span>
          </div>
          <CardTitle class="text-lg">
            {{ latestAnnouncement.title }}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p class="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
            {{ latestAnnouncement.body }}
          </p>
        </CardContent>
      </Card>
    </section>

    <section v-if="(schedule?.length ?? 0) > 0" class="space-y-2">
      <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Class Schedule
      </h2>
      <div class="flex flex-wrap gap-2">
        <Badge
          v-for="slot in schedule"
          :key="slot.id"
          variant="outline"
          class="px-3 py-1.5 text-sm font-normal"
        >
          {{ WEEKDAYS[slot.weekday] }} {{ slot.start_time.slice(0, 5) }}–{{ slot.end_time.slice(0, 5) }}
          <template v-if="slot.room">
            · {{ slot.room }}
          </template>
        </Badge>
      </div>
    </section>

    <section class="space-y-3">
      <h2 class="text-lg font-semibold tracking-tight">
        Class Documents
      </h2>

      <div v-if="loadingDocs" class="space-y-3">
        <Skeleton class="h-24 w-full rounded-xl" />
        <Skeleton class="h-24 w-full rounded-xl" />
      </div>

      <div v-else-if="(documents?.length ?? 0) > 0" class="flex flex-col gap-3">
        <Card v-for="doc in documents" :key="doc.id">
          <CardContent class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="space-y-1">
              <p class="font-medium leading-snug">
                {{ doc.title }}
              </p>
              <p v-if="doc.description" class="text-sm text-muted-foreground">
                {{ doc.description }}
              </p>
              <p class="text-xs text-muted-foreground">
                {{ formatDate(doc.created_at) }} · {{ formatBytes(doc.size_bytes) }}
              </p>
            </div>
            <Button
              class="min-h-11 w-full shrink-0 sm:w-auto sm:px-5"
              :disabled="downloadingId === doc.id"
              @click="downloadDoc(doc)"
            >
              <Icon name="i-lucide-download" class="mr-2 size-4" />
              {{ downloadingId === doc.id ? 'Preparing...' : 'Download' }}
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card v-else>
        <CardContent class="py-8 text-center text-sm text-muted-foreground">
          No class documents have been uploaded yet.
        </CardContent>
      </Card>
    </section>
  </div>
</template>
