<script setup lang="ts">
import type { AdminSummaryDTO, ClassDTO, ClassEnrollmentRequestDTO, ClassPerformanceDTO, StudentDTO } from '#shared/types/domain'
import { CLASS_GRADES, CLASS_SUBJECTS, normalizeClassSubject } from '#shared/constants/content'
import { groupClassesByGrade, sortClassesForDisplay } from '#shared/utils/classUtils'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t } = useLocale()
const route = useRoute()
const router = useRouter()

const { data: classes, pending, error, refresh } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})
const { data: students, refresh: refreshStudents } = useInstantFetch<StudentDTO[]>('/api/students', {
  key: 'admin-students',
})
const { data: pendingRequests, refresh: refreshPendingRequests } = useInstantFetch<ClassEnrollmentRequestDTO[]>('/api/class-requests?status=pending', {
  key: 'admin-pending-class-requests',
})
const { data: summary, refresh: refreshSummary } = useInstantFetch<AdminSummaryDTO>('/api/admin/summary', {
  key: 'admin-summary',
})

useLiveTopics(['classes', 'documents', 'students', 'approvals', 'payments', 'settings'], () => {
  void refresh()
  void refreshStudents()
  void refreshPendingRequests()
  void refreshSummary()
})

const performanceByClassId = computed(() => {
  const map = new Map<string, ClassPerformanceDTO>()
  for (const row of summary.value?.classPerformance ?? []) {
    map.set(row.classId, row)
  }
  return map
})

const viewMode = ref<'cards' | 'list'>('cards')
onMounted(() => {
  const saved = localStorage.getItem('classes-view-mode')
  if (saved === 'cards' || saved === 'list')
    viewMode.value = saved
})
watch(viewMode, (mode) => {
  if (import.meta.client)
    localStorage.setItem('classes-view-mode', mode)
})

const pendingCountByClassId = computed(() => {
  const counts = new Map<string, number>()
  for (const req of pendingRequests.value ?? []) {
    if (req.status === 'pending')
      counts.set(req.class_id, (counts.get(req.class_id) ?? 0) + 1)
  }
  return counts
})

const subjectOptions: ReadonlyArray<{ value: 'all' | 'Chemistry' | 'Mathematic', label: string }> = [
  { value: 'all', label: 'All Subjects' },
  ...CLASS_SUBJECTS,
]
const statusOptions: ReadonlyArray<{ value: 'all' | 'active' | 'archived', label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
]

function parseInitialSubject(raw: unknown): 'all' | 'Chemistry' | 'Mathematic' {
  if (typeof raw !== 'string')
    return 'all'
  const normalized = normalizeClassSubject(raw)
  return normalized === 'Chemistry' || normalized === 'Mathematic' ? normalized : 'all'
}

function parseInitialGrade(raw: unknown): string {
  if (typeof raw !== 'string')
    return 'all'
  if (raw === 'none')
    return 'none'
  return CLASS_GRADES.some(g => g.value === raw) ? raw : 'all'
}

function parseInitialStatus(raw: unknown): 'all' | 'active' | 'archived' {
  return raw === 'active' || raw === 'archived' ? raw : 'all'
}

const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const subjectFilter = ref<'all' | 'Chemistry' | 'Mathematic'>(parseInitialSubject(route.query.subject))
const gradeFilter = ref<string>(parseInitialGrade(route.query.grade))
const statusFilter = ref<'all' | 'active' | 'archived'>(parseInitialStatus(route.query.status))
const pendingOnlyFilter = ref(route.query.pending === '1' || route.query.pending === 'true')

watch(() => [route.query.q, route.query.subject, route.query.grade, route.query.status, route.query.pending], ([qVal, subVal, gradeVal, statusVal, pendingVal]) => {
  const nextSearch = typeof qVal === 'string' ? qVal : ''
  const nextSub = parseInitialSubject(subVal)
  const nextGrade = parseInitialGrade(gradeVal)
  const nextStatus = parseInitialStatus(statusVal)
  const nextPending = pendingVal === '1' || pendingVal === 'true'

  if (search.value !== nextSearch)
    search.value = nextSearch
  if (subjectFilter.value !== nextSub)
    subjectFilter.value = nextSub
  if (gradeFilter.value !== nextGrade)
    gradeFilter.value = nextGrade
  if (statusFilter.value !== nextStatus)
    statusFilter.value = nextStatus
  if (pendingOnlyFilter.value !== nextPending)
    pendingOnlyFilter.value = nextPending
})

watch([search, subjectFilter, gradeFilter, statusFilter, pendingOnlyFilter], ([qVal, subVal, gradeVal, statusVal, pendingVal]) => {
  const nextQuery: Record<string, string> = {}
  if (qVal.trim())
    nextQuery.q = qVal.trim()
  if (subVal !== 'all')
    nextQuery.subject = subVal
  if (gradeVal !== 'all')
    nextQuery.grade = gradeVal
  if (statusVal !== 'all')
    nextQuery.status = statusVal
  if (pendingVal)
    nextQuery.pending = '1'
  void router.replace({ query: nextQuery })
})

const showForm = ref(false)
const editingClass = ref<ClassDTO | null>(null)
const duplicatingClass = ref<ClassDTO | null>(null)
const managingStudentsClassId = ref<string | null>(null)
const deletingClass = ref<ClassDTO | null>(null)
const deleting = ref(false)
const saving = ref(false)
const busyId = ref<string | null>(null)

const managingStudentsClass = computed(() => {
  if (!managingStudentsClassId.value)
    return null
  return (classes.value ?? []).find(c => c.id === managingStudentsClassId.value) ?? null
})

const pendingRequestsForManagingClass = computed(() => {
  const cid = managingStudentsClassId.value
  if (!cid)
    return []
  return (pendingRequests.value ?? []).filter(r => r.status === 'pending' && r.class_id === cid)
})

const totalClasses = computed(() => classes.value?.length ?? 0)
const activeClassesCount = computed(() => (classes.value ?? []).filter(c => c.active).length)
const archivedClassesCount = computed(() => totalClasses.value - activeClassesCount.value)

const totalActiveSeats = computed(() =>
  (classes.value ?? []).filter(c => c.active).reduce((sum, c) => sum + c.studentCount, 0),
)
const uniqueEnrolledStudentsCount = computed(() =>
  (students.value ?? []).filter(s => s.active && s.classIds.length > 0).length,
)
const totalPendingRequests = computed(() =>
  (pendingRequests.value ?? []).filter(r => r.status === 'pending').length,
)

const hasActiveFilter = computed(() =>
  Boolean(search.value.trim())
  || subjectFilter.value !== 'all'
  || gradeFilter.value !== 'all'
  || statusFilter.value !== 'all'
  || pendingOnlyFilter.value,
)

const filteredClasses = computed(() => {
  const list = classes.value ?? []
  const q = search.value.trim().toLowerCase()
  const filtered = list.filter((c) => {
    if (statusFilter.value === 'active' && !c.active)
      return false
    if (statusFilter.value === 'archived' && c.active)
      return false
    if (subjectFilter.value !== 'all' && normalizeClassSubject(c.subject) !== subjectFilter.value)
      return false
    if (gradeFilter.value === 'none' && c.grade)
      return false
    if (gradeFilter.value !== 'all' && gradeFilter.value !== 'none' && c.grade !== gradeFilter.value)
      return false
    if (pendingOnlyFilter.value && (pendingCountByClassId.value.get(c.id) ?? 0) === 0)
      return false
    if (q) {
      const matches = c.subject.toLowerCase().includes(q)
        || (c.grade || '').toLowerCase().includes(q)
        || (c.group_name || '').toLowerCase().includes(q)
        || c.teacher_name.toLowerCase().includes(q)
        || c.schedule_time.toLowerCase().includes(q)
        || (c.description || '').toLowerCase().includes(q)
      if (!matches)
        return false
    }
    return true
  })
  return sortClassesForDisplay(filtered)
})

const groupedClasses = computed(() => groupClassesByGrade(filteredClasses.value))
const showGradeHeaders = computed(() =>
  viewMode.value === 'cards' && gradeFilter.value === 'all' && groupedClasses.value.length > 1,
)

function groupStudentTotal(items: readonly ClassDTO[]): number {
  return items.reduce((sum, item) => sum + item.studentCount, 0)
}

function clearFilters() {
  search.value = ''
  subjectFilter.value = 'all'
  gradeFilter.value = 'all'
  statusFilter.value = 'all'
  pendingOnlyFilter.value = false
}

function togglePendingFilter() {
  if (totalPendingRequests.value === 0 && !pendingOnlyFilter.value)
    return
  pendingOnlyFilter.value = !pendingOnlyFilter.value
}

function openCreate() {
  editingClass.value = null
  duplicatingClass.value = null
  showForm.value = true
}

function openEdit(item: ClassDTO) {
  duplicatingClass.value = null
  editingClass.value = item
  showForm.value = true
}

function openDuplicate(item: ClassDTO) {
  editingClass.value = null
  duplicatingClass.value = item
  showForm.value = true
}

function handleFormOpenChange(val: boolean) {
  showForm.value = val
  if (!val) {
    editingClass.value = null
    duplicatingClass.value = null
  }
}

function syncCachesAfterClassChange() {
  invalidateFetchCache('student-classes')
  invalidateFetchCache('student-class-catalog')
  invalidateFetchCache('admin-documents')
  invalidateFetchCache('student-documents')
  invalidateFetchCache('admin-students')
  invalidateFetchCache('payments-')
  invalidateFetchCache('admin-reports-')
  invalidateFetchCache('admin-summary')
  invalidateFetchCache('admin-approvals')
  invalidateFetchCache('admin-class-requests')
  invalidateFetchCache('admin-pending-class-requests')
  notifyLiveChange(['classes', 'documents', 'students', 'payments'])
  void refreshSummary()
}

async function handleClassStudentsUpdated() {
  invalidateFetchCache('admin-students')
  invalidateFetchCache('admin-classes')
  invalidateFetchCache('student-classes')
  invalidateFetchCache('student-class-catalog')
  invalidateFetchCache('payments-')
  invalidateFetchCache('admin-reports-')
  invalidateFetchCache('admin-summary')
  notifyLiveChange(['students', 'classes', 'payments'])
  await Promise.all([refreshStudents(), refresh(), refreshSummary()])
}

async function handleClassRequestReviewed() {
  invalidateFetchCache('admin-pending-class-requests')
  invalidateFetchCache('admin-class-requests')
  invalidateFetchCache('admin-approvals')
  invalidateFetchCache('admin-classes')
  invalidateFetchCache('admin-students')
  invalidateFetchCache('admin-summary')
  invalidateFetchCache('payments-')
  invalidateFetchCache('admin-reports-')
  invalidateFetchCache('student-classes')
  invalidateFetchCache('student-class-catalog')
  notifyLiveChange(['approvals', 'students', 'classes', 'payments'])
  await Promise.all([refresh(), refreshStudents(), refreshPendingRequests(), refreshSummary()])
}

async function handleSaveClass(payload: {
  subject: string
  grade: string
  group_name: string | null
  teacher_name: string
  schedule_time: string
  price: number
  currency: string
  description: string | null
  active: boolean
}) {
  markLocalMutation()
  saving.value = true
  try {
    if (editingClass.value) {
      const updated = await $fetch<ClassDTO>(`/api/classes/${editingClass.value.id}`, {
        method: 'PATCH',
        body: payload,
      })
      if (classes.value) {
        classes.value = classes.value.map(c => (c.id === updated.id ? updated : c))
      }
      toast.success(`Updated "${payload.subject}"`)
    }
    else {
      const created = await $fetch<ClassDTO>('/api/classes', {
        method: 'POST',
        body: payload,
      })
      classes.value = [created, ...(classes.value ?? [])]
      toast.success(`Created "${payload.subject}"`)
    }
    showForm.value = false
    editingClass.value = null
    duplicatingClass.value = null
    syncCachesAfterClassChange()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save class')
  }
  finally {
    saving.value = false
  }
}

async function toggleActive(item: ClassDTO) {
  markLocalMutation()
  const snapshot = classes.value ? classes.value.map(c => ({ ...c })) : null
  const nextActive = !item.active
  if (classes.value) {
    classes.value = classes.value.map(c => (c.id === item.id ? { ...c, active: nextActive } : c))
  }
  busyId.value = item.id
  try {
    await $fetch(`/api/classes/${item.id}`, {
      method: 'PATCH',
      body: { active: nextActive },
    })
    syncCachesAfterClassChange()
    toast.success(nextActive ? `"${item.subject}" activated` : `"${item.subject}" archived`)
  }
  catch (err: any) {
    if (snapshot)
      classes.value = snapshot
    toast.error(err?.data?.message || 'Failed to update class status')
  }
  finally {
    busyId.value = null
  }
}

function requestDeleteClass(item: ClassDTO) {
  deletingClass.value = item
}

async function archiveClassInstead() {
  const item = deletingClass.value
  if (!item)
    return
  deletingClass.value = null
  if (item.active)
    await toggleActive(item)
}

async function confirmDeleteClass() {
  const item = deletingClass.value
  if (!item)
    return
  markLocalMutation()
  deleting.value = true
  const snapshot = classes.value ? classes.value.map(c => ({ ...c })) : null
  if (classes.value) {
    classes.value = classes.value.filter(c => c.id !== item.id)
  }
  busyId.value = item.id
  try {
    await $fetch(`/api/classes/${item.id}`, { method: 'DELETE' })
    deletingClass.value = null
    syncCachesAfterClassChange()
    toast.success(`Deleted "${item.subject}"`)
  }
  catch (err: any) {
    if (snapshot)
      classes.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete class')
  }
  finally {
    deleting.value = false
    busyId.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      :title="t('classes.title')"
      :description="t('classes.description')"
    >
      <template #actions>
        <Button class="pressable" @click="openCreate">
          <Icon name="i-lucide-plus" class="mr-2 size-4" />
          {{ t('classes.create') }}
        </Button>
      </template>
    </MotionPageHeader>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load classes</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <div class="grid gap-4 sm:grid-cols-3">
      <MotionStatCard
        title="Active Classes"
        :value="activeClassesCount"
        icon="i-lucide-book-open"
        icon-class="text-emerald-500"
        :delay="40"
      >
        <template #subtitle>
          {{ archivedClassesCount > 0 ? `${archivedClassesCount} archived · ${totalClasses} total` : `All ${totalClasses} class(es) visible to students` }}
        </template>
      </MotionStatCard>

      <MotionStatCard
        title="Active Enrollments"
        :value="totalActiveSeats"
        icon="i-lucide-users"
        :delay="90"
      >
        <template #subtitle>
          {{ uniqueEnrolledStudentsCount }} unique active student(s)
        </template>
      </MotionStatCard>

      <button
        type="button"
        class="pressable block h-full w-full rounded-xl text-left transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="[
          totalPendingRequests > 0 || pendingOnlyFilter ? 'cursor-pointer hover:-translate-y-0.5' : 'cursor-default',
          pendingOnlyFilter ? 'ring-2 ring-amber-500/60' : '',
        ]"
        :disabled="totalPendingRequests === 0 && !pendingOnlyFilter"
        @click="togglePendingFilter"
      >
        <MotionStatCard
          title="Pending Requests"
          :value="totalPendingRequests"
          icon="i-lucide-user-check"
          :icon-class="totalPendingRequests > 0 ? 'text-amber-500' : 'text-muted-foreground'"
          :delay="140"
        >
          <template #subtitle>
            <span v-if="totalPendingRequests > 0">
              {{ pendingOnlyFilter ? 'Filtered to pending (click to show all)' : 'Click to filter classes with requests' }}
            </span>
            <span v-else>All join requests reviewed</span>
          </template>
        </MotionStatCard>
      </button>
    </div>

    <MotionReveal :delay="160" class="flex flex-col gap-3">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div class="relative sm:w-64">
            <Icon name="i-lucide-search" class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              v-model="search"
              placeholder="Search subject, grade, group, teacher..."
              class="pl-8 pr-8"
            />
            <button
              v-if="search"
              type="button"
              class="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
              @click="search = ''"
            >
              <Icon name="i-lucide-x" class="size-3.5" />
            </button>
          </div>
          <Select v-model="gradeFilter">
            <SelectTrigger class="sm:w-40">
              <SelectValue :placeholder="t('common.allGrades')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {{ t('common.allGrades') }}
              </SelectItem>
              <SelectItem
                v-for="g in CLASS_GRADES"
                :key="g.value"
                :value="g.value"
              >
                {{ g.label }}
              </SelectItem>
              <SelectItem value="none">
                No Grade
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <MotionFilterPills v-model="subjectFilter" :options="subjectOptions" />
          <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
          <div class="inline-flex items-center rounded-md border bg-muted/40 p-0.5" role="group" aria-label="View layout">
            <Button
              type="button"
              size="sm"
              :variant="viewMode === 'cards' ? 'secondary' : 'ghost'"
              class="motion-pill pressable h-7 px-2 text-xs"
              title="Card view"
              aria-label="Card view"
              @click="viewMode = 'cards'"
            >
              <Icon name="i-lucide-layout-grid" class="size-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              :variant="viewMode === 'list' ? 'secondary' : 'ghost'"
              class="motion-pill pressable h-7 px-2 text-xs"
              title="List view"
              aria-label="List view"
              @click="viewMode = 'list'"
            >
              <Icon name="i-lucide-list" class="size-3.5" />
            </Button>
          </div>
          <Button
            v-if="hasActiveFilter"
            type="button"
            variant="ghost"
            size="sm"
            class="pressable h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            @click="clearFilters"
          >
            <Icon name="i-lucide-x" class="mr-1 size-3.5" />
            Clear
          </Button>
        </div>
      </div>

      <p v-if="hasActiveFilter && classes && classes.length > 0" class="text-xs text-muted-foreground tabular-nums">
        Showing {{ filteredClasses.length }} of {{ totalClasses }} classes
      </p>
    </MotionReveal>

    <MotionReveal :delay="190">
      <Transition name="fade-swap" mode="out-in">
        <MotionCardSkeleton
          v-if="pending && !classes"
          key="classes-loading"
          :count="3"
          grid-class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        />

        <MotionEmptyState
          v-else-if="filteredClasses.length === 0"
          key="classes-empty"
          illustration="empty-docs"
          card
          :title="hasActiveFilter ? 'No matching classes' : 'No classes created yet'"
          :description="hasActiveFilter ? 'Try clearing your search, subject, grade, or status filter.' : 'Create your first Chemistry or Mathematic class with grade, teacher, schedule time, and price.'"
        >
          <template #action>
            <Button v-if="hasActiveFilter" variant="outline" class="pressable" @click="clearFilters">
              <Icon name="i-lucide-rotate-ccw" class="mr-2 size-4" />
              Clear Filters
            </Button>
            <Button v-else class="pressable" @click="openCreate">
              <Icon name="i-lucide-plus" class="mr-2 size-4" />
              Create First Class
            </Button>
          </template>
        </MotionEmptyState>

        <div v-else key="classes-loaded">
          <Transition name="tab-swap" mode="out-in">
            <ClassesClassListTable
              v-if="viewMode === 'list'"
              key="classes-table"
              :items="filteredClasses"
              :busy-id="busyId"
              :pending-count-by-class-id="pendingCountByClassId"
              :performance-by-class-id="performanceByClassId"
              @edit="openEdit"
              @duplicate="openDuplicate"
              @manage-students="cls => managingStudentsClassId = cls.id"
              @toggle-active="toggleActive"
              @delete="requestDeleteClass"
            />

            <div v-else key="classes-grid">
              <div v-if="showGradeHeaders" class="space-y-6">
                <section v-for="group in groupedClasses" :key="group.key" class="space-y-3">
                  <div class="flex items-center justify-between border-b pb-1.5">
                    <h2
                      class="text-sm font-semibold tracking-tight"
                      :class="group.isArchivedGroup ? 'text-muted-foreground' : 'text-foreground'"
                    >
                      {{ group.label }}
                    </h2>
                    <span class="text-xs text-muted-foreground tabular-nums">
                      {{ group.items.length }} {{ group.items.length === 1 ? 'class' : 'classes' }} · {{ groupStudentTotal(group.items) }} {{ groupStudentTotal(group.items) === 1 ? 'student' : 'students' }}
                    </span>
                  </div>
                  <TransitionGroup
                    name="list"
                    tag="div"
                    class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                  >
                    <ClassesClassCard
                      v-for="item in group.items"
                      :key="item.id"
                      :item="item"
                      :busy="busyId === item.id"
                      :pending-request-count="pendingCountByClassId.get(item.id) ?? 0"
                      :performance="performanceByClassId.get(item.id) ?? null"
                      @edit="openEdit"
                      @duplicate="openDuplicate"
                      @manage-students="cls => managingStudentsClassId = cls.id"
                      @toggle-active="toggleActive"
                      @delete="requestDeleteClass"
                    />
                  </TransitionGroup>
                </section>
              </div>

              <TransitionGroup
                v-else
                name="list"
                tag="div"
                class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              >
                <ClassesClassCard
                  v-for="item in filteredClasses"
                  :key="item.id"
                  :item="item"
                  :busy="busyId === item.id"
                  :pending-request-count="pendingCountByClassId.get(item.id) ?? 0"
                  :performance="performanceByClassId.get(item.id) ?? null"
                  @edit="openEdit"
                  @duplicate="openDuplicate"
                  @manage-students="cls => managingStudentsClassId = cls.id"
                  @toggle-active="toggleActive"
                  @delete="requestDeleteClass"
                />
              </TransitionGroup>
            </div>
          </Transition>
        </div>
      </Transition>
    </MotionReveal>

    <ClassesClassFormDialog
      :open="showForm"
      :class-item="editingClass"
      :duplicate-from="duplicatingClass"
      :saving="saving"
      @update:open="handleFormOpenChange"
      @submit="handleSaveClass"
    />

    <ClassesClassStudentsDialog
      :class-item="managingStudentsClass"
      :students="students ?? []"
      :pending-requests="pendingRequestsForManagingClass"
      @close="managingStudentsClassId = null"
      @updated="handleClassStudentsUpdated"
      @request-reviewed="handleClassRequestReviewed"
    />

    <Dialog :open="Boolean(deletingClass)" @update:open="val => { if (!val && !deleting) deletingClass = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete Class "{{ deletingClass?.subject }}"?</DialogTitle>
          <DialogDescription>
            This permanently deletes the class. Past payment records and receipts remain safely intact, while enrolled links and shared class assignments are removed.
          </DialogDescription>
        </DialogHeader>
        <div v-if="deletingClass" class="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          <p v-if="deletingClass.grade || deletingClass.group_name">
            Grade / Group: <strong class="text-foreground">{{ [deletingClass.grade, deletingClass.group_name].filter(Boolean).join(' · ') }}</strong>
          </p>
          <p>
            Enrolled students: <strong class="text-foreground">{{ deletingClass.studentCount }}</strong> · Linked documents: <strong class="text-foreground">{{ deletingClass.documentCount }}</strong>
          </p>
        </div>
        <DialogFooter class="flex-wrap gap-2">
          <Button type="button" variant="outline" class="pressable" :disabled="deleting" @click="deletingClass = null">
            {{ t('common.cancel') }}
          </Button>
          <Button
            v-if="deletingClass?.active"
            type="button"
            variant="secondary"
            class="pressable"
            :disabled="deleting"
            @click="archiveClassInstead"
          >
            Archive Instead
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deleting" @click="confirmDeleteClass">
            {{ deleting ? 'Deleting...' : 'Delete Permanently' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
