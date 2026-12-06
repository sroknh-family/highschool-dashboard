<script setup lang="ts">
import type { AnnouncementDTO, DocumentDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { DOCUMENT_CATEGORIES, WEEKDAYS_SHORT } from '#shared/constants/content'

definePageMeta({
  layout: 'student',
  middleware: 'auth',
})

const { formatBytes, formatDate, formatTime, documentFileIcon, documentCategoryLabel, announcementCategoryLabel } = useFormatters()

const { data: announcements, pending: loadingAnn, refresh: refreshAnn } = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
  key: 'student-announcements',
})
const { data: documents, pending: loadingDocs, refresh: refreshDocs } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'student-documents',
})
const { data: schedule, refresh: refreshSched } = useInstantFetch<ScheduleSlotDTO[]>('/api/schedule', {
  key: 'student-schedule',
})

useLiveTopics(['announcements'], () => refreshAnn())
useLiveTopics(['documents'], () => refreshDocs())
useLiveTopics(['schedule'], () => refreshSched())

const latestAnnouncement = computed(() => announcements.value?.[0] ?? null)
const previousAnnouncements = computed(() => (announcements.value ?? []).slice(1))
const showAllAnnouncements = ref(false)

const docSearch = ref('')
const docCategory = ref('all')

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = docSearch.value.trim().toLowerCase()
  return list.filter((doc) => {
    const matchesCat = docCategory.value === 'all' || doc.category === docCategory.value
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
    return matchesCat && matchesQuery
  })
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <section v-if="loadingAnn && !announcements">
      <Skeleton class="h-36 w-full rounded-xl" />
    </section>

    <section v-else-if="latestAnnouncement" class="space-y-3">
      <Card class="border-primary/30 bg-primary/5">
        <CardHeader class="space-y-1 pb-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <Badge variant="default">
                {{ latestAnnouncement.pinned ? 'Pinned Announcement' : 'Latest Announcement' }}
              </Badge>
              <Badge variant="secondary">
                {{ announcementCategoryLabel(latestAnnouncement.category) }}
              </Badge>
            </div>
            <span class="text-xs text-muted-foreground">
              {{ formatDate(latestAnnouncement.created_at) }}
            </span>
          </div>
          <CardTitle class="text-lg">
            {{ latestAnnouncement.title }}
          </CardTitle>
        </CardHeader>
        <CardContent class="space-y-3">
          <p class="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
            {{ latestAnnouncement.body }}
          </p>
          <Button
            v-if="previousAnnouncements.length > 0"
            variant="ghost"
            size="sm"
            class="min-h-10 px-3 text-xs"
            @click="showAllAnnouncements = !showAllAnnouncements"
          >
            {{ showAllAnnouncements ? 'Hide previous announcements' : `View ${previousAnnouncements.length} earlier announcement(s)` }}
          </Button>
        </CardContent>
      </Card>

      <Transition name="fade-swap">
        <div v-if="showAllAnnouncements && previousAnnouncements.length > 0" class="flex flex-col gap-2.5">
          <Card v-for="ann in previousAnnouncements" :key="ann.id">
            <CardHeader class="space-y-1 pb-2">
              <div class="flex items-center justify-between gap-2">
                <Badge variant="outline">
                  {{ announcementCategoryLabel(ann.category) }}
                </Badge>
                <span class="text-xs text-muted-foreground">{{ formatDate(ann.created_at) }}</span>
              </div>
              <CardTitle class="text-base">
                {{ ann.title }}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p class="whitespace-pre-line text-sm text-muted-foreground">
                {{ ann.body }}
              </p>
            </CardContent>
          </Card>
        </div>
      </Transition>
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
          {{ WEEKDAYS_SHORT[slot.weekday] }} {{ formatTime(slot.start_time) }}–{{ formatTime(slot.end_time) }}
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

      <div class="space-y-2.5">
        <Input
          v-model="docSearch"
          placeholder="Search handouts, worksheets..."
          class="h-11"
        />
        <div class="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            class="pressable min-h-9"
            :variant="docCategory === 'all' ? 'default' : 'outline'"
            @click="docCategory = 'all'"
          >
            All
          </Button>
          <Button
            v-for="cat in DOCUMENT_CATEGORIES"
            :key="cat.value"
            size="sm"
            class="pressable min-h-9"
            :variant="docCategory === cat.value ? 'default' : 'outline'"
            @click="docCategory = cat.value"
          >
            {{ cat.label }}
          </Button>
        </div>
      </div>

      <div v-if="loadingDocs && !documents" class="space-y-3">
        <Skeleton class="h-24 w-full rounded-xl" />
        <Skeleton class="h-24 w-full rounded-xl" />
      </div>

      <TransitionGroup v-else-if="filteredDocuments.length > 0" name="list" tag="div" class="flex flex-col gap-3">
        <Card v-for="doc in filteredDocuments" :key="doc.id" class="transition-colors hover:border-foreground/20">
          <CardContent class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-start gap-3">
              <Icon :name="documentFileIcon(doc.mime_type, doc.title)" class="mt-1 size-5 shrink-0 text-primary" />
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="font-medium leading-snug">
                    {{ doc.title }}
                  </p>
                  <Badge variant="secondary" class="text-xs">
                    {{ documentCategoryLabel(doc.category) }}
                  </Badge>
                </div>
                <p v-if="doc.description" class="text-sm text-muted-foreground">
                  {{ doc.description }}
                </p>
                <p class="text-xs text-muted-foreground">
                  {{ formatDate(doc.created_at) }} · {{ formatBytes(doc.size_bytes) }}
                </p>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 sm:shrink-0">
              <Button
                variant="outline"
                class="pressable min-h-11 flex-1 sm:flex-initial sm:px-4"
                as-child
              >
                <a
                  :href="`/api/documents/${doc.id}/download?redirect=1&inline=1`"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="i-lucide-eye" class="mr-2 size-4" />
                  View
                </a>
              </Button>
              <Button
                class="pressable min-h-11 flex-1 sm:flex-initial sm:px-5"
                as-child
              >
                <a :href="`/api/documents/${doc.id}/download?redirect=1`">
                  <Icon name="i-lucide-download" class="mr-2 size-4" />
                  Download
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      </TransitionGroup>

      <Card v-else>
        <CardContent class="flex flex-col items-center gap-3 py-10 text-center">
          <MotionStateIllustration name="empty-docs" size="lg" />
          <p class="text-sm text-muted-foreground">
            {{ docSearch || docCategory !== 'all' ? 'No documents match your filter.' : 'No class documents have been uploaded yet.' }}
          </p>
        </CardContent>
      </Card>
    </section>
  </div>
</template>
