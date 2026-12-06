<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { data: classes, pending, error, refresh } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['classes', 'documents'], () => refresh())

const search = ref('')
const statusFilter = ref<'all' | 'active' | 'archived'>('all')
const statusOptions: ReadonlyArray<{ value: 'all' | 'active' | 'archived', label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
]

const showForm = ref(false)
const editingClass = ref<ClassDTO | null>(null)
const saving = ref(false)
const busyId = ref<string | null>(null)

const totalClasses = computed(() => classes.value?.length ?? 0)
const activeClassesCount = computed(() => (classes.value ?? []).filter(c => c.active).length)
const assignedDocsCount = computed(() => (classes.value ?? []).reduce((sum, c) => sum + c.documentCount, 0))

const filteredClasses = computed(() => {
  const list = classes.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((c) => {
    if (statusFilter.value === 'active' && !c.active)
      return false
    if (statusFilter.value === 'archived' && c.active)
      return false
    if (q) {
      const matches = c.subject.toLowerCase().includes(q)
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
  invalidateFetchCache('admin-documents')
  invalidateFetchCache('student-documents')
  notifyLiveChange(['classes', 'documents'])
}

async function handleSaveClass(payload: {
  subject: string
  teacher_name: string
  schedule_time: string
  price: number
  currency: string
  description: string | null
  active: boolean
}) {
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

async function deleteClassItem(item: ClassDTO) {
  markLocalMutation()
  const snapshot = classes.value ? classes.value.map(c => ({ ...c })) : null
  if (classes.value) {
    classes.value = classes.value.filter(c => c.id !== item.id)
  }
  busyId.value = item.id
  try {
    await $fetch(`/api/classes/${item.id}`, { method: 'DELETE' })
    syncCachesAfterClassChange()
    toast.success(`Deleted "${item.subject}"`)
  }
  catch (err: any) {
    if (snapshot)
      classes.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete class')
  }
  finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      title="Classes"
      description="Create classes with subject, teacher, time, and price to organize student documents."
    >
      <template #actions>
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/documents">
            <Icon name="i-lucide-file-text" class="mr-2 size-4" />
            Manage Documents
          </NuxtLink>
        </Button>
        <Button class="pressable" @click="openCreate">
          <Icon name="i-lucide-plus" class="mr-2 size-4" />
          Create Class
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

    <MotionReveal :delay="160" class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Input
        v-model="search"
        placeholder="Search subject, teacher, or time..."
        class="sm:max-w-xs"
      />
      <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
    </MotionReveal>

    <MotionReveal :delay="190">
      <div v-if="pending && !classes" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton v-for="i in 3" :key="i" class="h-52 w-full rounded-xl" />
      </div>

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
          @edit="openEdit"
          @toggle-active="toggleActive"
          @delete="deleteClassItem"
        />
      </TransitionGroup>

      <MotionEmptyState
        v-else
        illustration="empty-docs"
        card
        :title="search || statusFilter !== 'all' ? 'No matching classes' : 'No classes created yet'"
        :description="search || statusFilter !== 'all' ? 'Try clearing your search or status filter.' : 'Create your first class with subject, teacher, schedule time, and price.'"
      >
        <template v-if="!search && statusFilter === 'all'" #action>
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
  </div>
</template>
