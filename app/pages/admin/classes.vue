<script setup lang="ts">
import type { ClassDTO, ClassEnrollmentRequestDTO, StudentDTO } from '#shared/types/domain'
import { CLASS_GRADES, CLASS_SUBJECTS, normalizeClassSubject } from '#shared/constants/content'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t } = useLocale()
const { data: classes, pending, error, refresh } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})
const { data: students, refresh: refreshStudents } = useInstantFetch<StudentDTO[]>('/api/students', {
  key: 'admin-students',
})
const { data: pendingRequests, refresh: refreshPendingRequests } = useInstantFetch<ClassEnrollmentRequestDTO[]>('/api/class-requests?status=pending', {
  key: 'admin-pending-class-requests',
})

useLiveTopics(['classes', 'documents', 'students', 'approvals'], () => {
  void refresh()
  void refreshStudents()
  void refreshPendingRequests()
})

const pendingCountByClassId = computed(() => {
  const counts = new Map<string, number>()
  for (const req of pendingRequests.value ?? []) {
    if (req.status === 'pending')
      counts.set(req.class_id, (counts.get(req.class_id) ?? 0) + 1)
  }
  return counts
})

const search = ref('')
const subjectFilter = ref<'all' | 'Chemistry' | 'Mathematic'>('all')
const subjectOptions: ReadonlyArray<{ value: 'all' | 'Chemistry' | 'Mathematic', label: string }> = [
  { value: 'all', label: 'All Subjects' },
  ...CLASS_SUBJECTS,
]
const gradeFilter = ref<string>('all')
const statusFilter = ref<'all' | 'active' | 'archived'>('all')
const statusOptions: ReadonlyArray<{ value: 'all' | 'active' | 'archived', label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
]

const showForm = ref(false)
const editingClass = ref<ClassDTO | null>(null)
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

const totalClasses = computed(() => classes.value?.length ?? 0)
const activeClassesCount = computed(() => (classes.value ?? []).filter(c => c.active).length)
const assignedDocsCount = computed(() => (classes.value ?? []).reduce((sum, c) => sum + c.documentCount, 0))

const hasActiveFilter = computed(() =>
  Boolean(search.value.trim()) || subjectFilter.value !== 'all' || gradeFilter.value !== 'all' || statusFilter.value !== 'all',
)

const filteredClasses = computed(() => {
  const list = classes.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((c) => {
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
})

function openCreate() {
  editingClass.value = null
  showForm.value = true
}

function openEdit(item: ClassDTO) {
  editingClass.value = item
  showForm.value = true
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
  await Promise.all([refreshStudents(), refresh()])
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
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/documents">
            <Icon name="i-lucide-file-text" class="mr-2 size-4" />
            {{ t('nav.documents') }}
          </NuxtLink>
        </Button>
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
        title="Total Classes"
        :value="totalClasses"
        icon="i-lucide-book-open"
        :delay="40"
      >
        <template #subtitle>
          Organized class subjects
        </template>
      </MotionStatCard>

      <MotionStatCard
        title="Active Classes"
        :value="activeClassesCount"
        icon="i-lucide-check-circle-2"
        icon-class="text-emerald-500"
        :delay="90"
      >
        <template #subtitle>
          Visible in student portal
        </template>
      </MotionStatCard>

      <MotionStatCard
        title="Assigned Documents"
        :value="assignedDocsCount"
        icon="i-lucide-folder-open"
        :delay="140"
      >
        <template #subtitle>
          Files linked to classes
        </template>
      </MotionStatCard>
    </div>

    <MotionReveal :delay="160" class="flex flex-col gap-3">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            v-model="search"
            placeholder="Search subject, grade, group, or teacher..."
            class="sm:w-64"
          />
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
        </div>
      </div>
    </MotionReveal>

    <MotionReveal :delay="190">
      <MotionCardSkeleton
        v-if="pending && !classes"
        :count="3"
        grid-class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      />

      <TransitionGroup
        v-else-if="filteredClasses.length > 0"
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
          @edit="openEdit"
          @manage-students="cls => managingStudentsClassId = cls.id"
          @toggle-active="toggleActive"
          @delete="requestDeleteClass"
        />
      </TransitionGroup>

      <MotionEmptyState
        v-else
        illustration="empty-docs"
        card
        :title="hasActiveFilter ? 'No matching classes' : 'No classes created yet'"
        :description="hasActiveFilter ? 'Try clearing your search, subject, grade, or status filter.' : 'Create your first Chemistry or Mathematic class with grade, teacher, schedule time, and price.'"
      >
        <template v-if="!hasActiveFilter" #action>
          <Button class="pressable" @click="openCreate">
            <Icon name="i-lucide-plus" class="mr-2 size-4" />
            Create First Class
          </Button>
        </template>
      </MotionEmptyState>
    </MotionReveal>

    <ClassesClassFormDialog
      v-model:open="showForm"
      :class-item="editingClass"
      :saving="saving"
      @submit="handleSaveClass"
    />

    <ClassesClassStudentsDialog
      :class-item="managingStudentsClass"
      :students="students ?? []"
      @close="managingStudentsClassId = null"
      @updated="handleClassStudentsUpdated"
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
