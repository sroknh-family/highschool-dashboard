<script setup lang="ts">
import type { AnnouncementDTO, ClassDTO, DocumentDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { CLASS_GRADES, CLASS_SUBJECTS, DOCUMENT_CATEGORIES, normalizeClassSubject, WEEKDAYS_SHORT } from '#shared/constants/content'

definePageMeta({
  layout: 'student',
  middleware: 'auth',
})

const { formatBytes, formatDate, formatTime, formatPrice, formatClassLabel, documentFileIcon, documentCategoryLabel, announcementCategoryLabel } = useFormatters()

const { data: announcements, pending: loadingAnn, refresh: refreshAnnouncements } = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
  key: 'student-announcements',
})
const { data: documents, pending: loadingDocs, refresh: refreshDocuments } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'student-documents',
})
const { data: schedule, refresh: refreshSchedule } = useInstantFetch<ScheduleSlotDTO[]>('/api/schedule', {
  key: 'student-schedule',
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'student-classes',
})

useLiveTopics(['announcements', 'documents', 'schedule', 'classes'], () => {
  void refreshAnnouncements()
  void refreshDocuments()
  void refreshSchedule()
  void refreshClasses()
})

const latestAnnouncement = computed(() => announcements.value?.[0] ?? null)
const previousAnnouncements = computed(() => (announcements.value ?? []).slice(1))
const showAllAnnouncements = ref(false)

const docSearch = ref('')
const docCategory = ref('all')
const selectedSubject = ref<'all' | 'Chemistry' | 'Mathematic'>('all')
const selectedGrade = ref<string>('all')
const selectedClass = ref('all')

const subjectOptions: ReadonlyArray<{ value: 'all' | 'Chemistry' | 'Mathematic', label: string }> = [
  { value: 'all', label: 'All Subjects' },
  ...CLASS_SUBJECTS,
]

const availableGrades = computed(() => {
  const existing = new Set((classes.value ?? []).map(c => c.grade).filter((g): g is string => Boolean(g)))
  return CLASS_GRADES.filter(g => existing.has(g.value))
})

const filteredClasses = computed(() => {
  return (classes.value ?? []).filter((cls) => {
    if (selectedSubject.value !== 'all' && normalizeClassSubject(cls.subject) !== selectedSubject.value)
      return false
    if (selectedGrade.value !== 'all' && cls.grade !== selectedGrade.value)
      return false
    return true
  })
})

const docCategoryOptions = computed(() => [
  { value: 'all', label: 'All' },
  ...DOCUMENT_CATEGORIES.map(c => ({ value: c.value, label: c.label })),
])

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = docSearch.value.trim().toLowerCase()
  return list.filter((doc) => {
    const matchesCat = docCategory.value === 'all' || doc.category === docCategory.value
    const matchesClass = selectedClass.value === 'all' || doc.class_id === selectedClass.value
    const matchesSubject = selectedSubject.value === 'all'
      || normalizeClassSubject(doc.classInfo?.subject) === selectedSubject.value
    const matchesGrade = selectedGrade.value === 'all' || doc.classInfo?.grade === selectedGrade.value
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || (doc.classInfo?.subject || '').toLowerCase().includes(q)
      || (doc.classInfo?.grade || '').toLowerCase().includes(q)
    return matchesCat && matchesClass && matchesSubject && matchesGrade && matchesQuery
  })
})

function toggleClassFilter(classId: string) {
  selectedClass.value = selectedClass.value === classId ? 'all' : classId
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <section v-if="loadingAnn && !announcements">
      <Skeleton class="h-36 w-full rounded-xl" />
    </section>

    <MotionReveal v-else-if="latestAnnouncement" as="section" class="space-y-3">
      <Card class="motion-card border-primary/30 bg-primary/5">
        <CardHeader class="space-y-1 pb-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <Badge variant="default">
                {{ latestAnnouncement.pinned ? 'Pinned Announcement' : 'Latest Announcement' }}
              </Badge>
              <Badge v-if="latestAnnouncement.classInfo" variant="outline">
                {{ formatClassLabel(latestAnnouncement.classInfo) }}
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
            class="pressable min-h-10 px-3 text-xs"
            @click="showAllAnnouncements = !showAllAnnouncements"
          >
            {{ showAllAnnouncements ? 'Hide previous announcements' : `View ${previousAnnouncements.length} earlier announcement(s)` }}
          </Button>
        </CardContent>
      </Card>

      <Transition name="fade-swap">
        <div v-if="showAllAnnouncements && previousAnnouncements.length > 0" class="flex flex-col gap-2.5">
          <Card v-for="ann in previousAnnouncements" :key="ann.id" class="motion-card">
            <CardHeader class="space-y-1 pb-2">
              <div class="flex items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <Badge v-if="ann.classInfo" variant="outline">
                    {{ formatClassLabel(ann.classInfo) }}
                  </Badge>
                  <Badge variant="secondary">
                    {{ announcementCategoryLabel(ann.category) }}
                  </Badge>
                </div>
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
    </MotionReveal>

    <MotionReveal v-if="(schedule?.length ?? 0) > 0" as="section" :delay="70" class="space-y-2">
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
    </MotionReveal>

    <MotionReveal v-if="(classes?.length ?? 0) > 0" as="section" :delay="100" class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          {{ (classes?.length ?? 0) === 1 ? 'My Class' : 'My Classes' }}
        </h2>
        <Button
          v-if="selectedClass !== 'all' || selectedSubject !== 'all' || selectedGrade !== 'all'"
          variant="ghost"
          size="sm"
          class="pressable h-7 px-2 text-xs"
          @click="selectedClass = 'all'; selectedSubject = 'all'; selectedGrade = 'all'"
        >
          Show All Classes
        </Button>
      </div>

      <div v-if="(classes?.length ?? 0) > 1" class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <MotionFilterPills v-model="selectedSubject" :options="subjectOptions" button-class="min-h-9" />
        <Select v-if="availableGrades.length > 0" v-model="selectedGrade">
          <SelectTrigger class="sm:w-40">
            <SelectValue placeholder="All Grades" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              All Grades
            </SelectItem>
            <SelectItem v-for="g in availableGrades" :key="g.value" :value="g.value">
              {{ g.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <button
          v-for="cls in filteredClasses"
          :key="cls.id"
          type="button"
          class="text-left"
          @click="toggleClassFilter(cls.id)"
        >
          <Card
            class="motion-card pressable h-full"
            :class="selectedClass === cls.id ? 'border-primary bg-primary/5' : ''"
          >
            <CardContent class="space-y-2 p-4">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 space-y-1">
                  <p class="font-semibold leading-snug">
                    {{ cls.subject }}
                  </p>
                  <Badge v-if="cls.grade" variant="outline" class="text-[11px]">
                    {{ cls.grade }}
                  </Badge>
                </div>
                <Badge variant="secondary" class="shrink-0 tabular-nums">
                  {{ formatPrice(cls.price, cls.currency) }}
                </Badge>
              </div>
              <div class="space-y-1 text-xs text-muted-foreground">
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-user" class="size-3.5 shrink-0" />
                  <span>{{ cls.teacher_name }}</span>
                </p>
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-clock" class="size-3.5 shrink-0" />
                  <span>{{ cls.schedule_time }}</span>
                </p>
              </div>
              <div class="pt-0.5 text-xs font-medium text-primary">
                {{ cls.documentCount }} doc(s) · {{ selectedClass === cls.id ? 'Filtered (tap to clear)' : 'Tap to filter docs' }}
              </div>
            </CardContent>
          </Card>
        </button>
      </div>
    </MotionReveal>

    <MotionReveal v-else-if="classes && classes.length === 0" as="section" :delay="100">
      <Card class="motion-card border-dashed">
        <CardContent class="flex items-center gap-3 p-4 text-sm text-muted-foreground">
          <Icon name="i-lucide-book-open" class="size-4 shrink-0 text-primary" />
          <span>General announcements and shared handouts appear below. Your class-specific materials will show here once your teacher assigns you to a class.</span>
        </CardContent>
      </Card>
    </MotionReveal>

    <MotionReveal as="section" :delay="130" class="space-y-3">
      <h2 class="text-lg font-semibold tracking-tight">
        Class Documents
      </h2>

      <div class="space-y-2.5">
        <Input
          v-model="docSearch"
          placeholder="Search handouts, worksheets..."
          class="h-11"
        />
        <MotionFilterPills
          v-model="docCategory"
          :options="docCategoryOptions"
          button-class="min-h-9"
        />
      </div>

      <MotionCardSkeleton v-if="loadingDocs && !documents" :count="2" />

      <TransitionGroup v-else-if="filteredDocuments.length > 0" name="list" tag="div" class="flex flex-col gap-3">
        <Card v-for="doc in filteredDocuments" :key="doc.id" class="motion-card">
          <CardContent class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-start gap-3">
              <Icon :name="documentFileIcon(doc.mime_type, doc.title)" class="mt-1 size-5 shrink-0 text-primary" />
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="font-medium leading-snug">
                    {{ doc.title }}
                  </p>
                  <Badge v-if="doc.classInfo" variant="outline" class="text-xs">
                    {{ formatClassLabel(doc.classInfo) }}
                  </Badge>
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

      <MotionEmptyState
        v-else
        illustration="empty-docs"
        card
        :description="docSearch || docCategory !== 'all' || selectedClass !== 'all' || selectedSubject !== 'all' || selectedGrade !== 'all' ? 'No documents match your filter.' : 'No class documents have been uploaded yet.'"
      />
    </MotionReveal>
  </div>
</template>
