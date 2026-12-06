<script setup lang="ts">
import type { ClassDTO, StudentDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { formatPrice, formatClassLabel } = useFormatters()
const search = ref('')
const showAddDialog = ref(false)
const editingStudent = ref<StudentDTO | null>(null)
const saving = ref(false)

const deletingStudent = ref<StudentDTO | null>(null)
const deleteAlsoUser = ref(true)
const deleting = ref(false)

const { data: students, pending, error, refresh } = useInstantFetch<StudentDTO[]>('/api/students', {
  key: 'admin-students',
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['students', 'approvals', 'classes'], () => {
  void refresh()
  void refreshClasses()
})

const filteredStudents = computed(() => {
  const list = students.value ?? []
  const q = search.value.trim().toLowerCase()
  if (!q)
    return list
  return list.filter(s =>
    s.full_name.toLowerCase().includes(q)
    || (s.contact || '').toLowerCase().includes(q)
    || (s.linkedUser?.username || '').toLowerCase().includes(q)
    || (s.classInfo?.subject || '').toLowerCase().includes(q)
    || (s.classInfo?.grade || '').toLowerCase().includes(q),
  )
})

async function addStudent(payload: { fullName: string, contact: string | null, classId: string | null }) {
  markLocalMutation()
  saving.value = true
  try {
    await $fetch('/api/students', {
      method: 'POST',
      body: {
        full_name: payload.fullName,
        contact: payload.contact,
        class_id: payload.classId,
      },
    })
    showAddDialog.value = false
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'payments'])
    toast.success('Student added')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to add student')
  }
  finally {
    saving.value = false
  }
}

function openEdit(student: StudentDTO) {
  editingStudent.value = student
}

async function saveEdit(payload: { fullName: string, contact: string | null, classId: string | null }) {
  if (!editingStudent.value)
    return
  markLocalMutation()
  saving.value = true
  try {
    await $fetch(`/api/students/${editingStudent.value.id}`, {
      method: 'PATCH',
      body: {
        full_name: payload.fullName,
        contact: payload.contact,
        class_id: payload.classId,
      },
    })
    invalidateFetchCache('admin-students')
    invalidateFetchCache(`student-${editingStudent.value.id}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'payments'])
    editingStudent.value = null
    toast.success('Student updated')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update student')
  }
  finally {
    saving.value = false
  }
}

async function toggleActive(student: StudentDTO) {
  markLocalMutation()
  const snapshot = students.value ? students.value.map(s => ({ ...s })) : null
  const nextActive = !student.active
  if (students.value) {
    students.value = students.value.map(s =>
      s.id === student.id ? { ...s, active: nextActive } : s,
    )
  }

  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PATCH',
      body: { active: nextActive },
    })
    invalidateFetchCache(`student-${student.id}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students'])
    toast.success(nextActive ? 'Student activated' : 'Student deactivated')
  }
  catch (err: any) {
    if (snapshot)
      students.value = snapshot
    toast.error(err?.data?.message || 'Failed to update student status')
  }
}

function requestDeleteStudent(student: StudentDTO) {
  deletingStudent.value = student
  deleteAlsoUser.value = Boolean(student.linkedUser)
}

async function confirmDeleteStudent() {
  const student = deletingStudent.value
  if (!student)
    return

  markLocalMutation()
  const includeUser = Boolean(student.linkedUser) && deleteAlsoUser.value
  const snapshot = students.value ? students.value.map(s => ({ ...s })) : null
  if (students.value) {
    students.value = students.value.filter(s => s.id !== student.id)
  }

  deleting.value = true
  try {
    await $fetch(`/api/students/${student.id}${includeUser ? '?deleteUser=1' : ''}`, { method: 'DELETE' })
    deletingStudent.value = null
    invalidateFetchCache(`student-${student.id}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'approvals', 'payments'])
    toast.success(`Deleted ${student.full_name}`)
  }
  catch (err: any) {
    if (snapshot)
      students.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete student')
  }
  finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      title="Students"
      description="Manage your class roster, minimal contact info, and active status."
    >
      <template #actions>
        <Button class="pressable" @click="showAddDialog = true">
          <Icon name="i-lucide-plus" class="mr-2 size-4" />
          Add Student
        </Button>
      </template>
    </MotionPageHeader>

    <MotionReveal :delay="60" class="flex items-center gap-3">
      <Input
        v-model="search"
        placeholder="Search students by name, contact, or @username..."
        class="max-w-sm"
      />
    </MotionReveal>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load students</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <MotionReveal :delay="100">
      <!-- Mobile cards -->
      <MotionCardSkeleton v-if="pending && !students" :count="3" class="md:hidden" />

      <TransitionGroup
        v-else
        name="list"
        tag="div"
        class="flex flex-col gap-3 md:hidden"
      >
        <Card v-for="student in filteredStudents" :key="student.id" class="motion-card">
          <CardContent class="space-y-3 p-4">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <NuxtLink :to="`/admin/students/${student.id}`" class="font-medium hover:underline">
                  {{ student.full_name }}
                </NuxtLink>
                <p class="text-xs text-muted-foreground">
                  {{ student.contact || 'No contact' }}
                  <template v-if="student.linkedUser">
                    · {{ student.linkedUser.username ? `@${student.linkedUser.username}` : student.linkedUser.name || 'Linked' }}
                  </template>
                </p>
                <div v-if="student.classInfo" class="mt-1">
                  <Badge variant="outline" class="text-[11px] font-normal">
                    {{ formatClassLabel(student.classInfo) }} · {{ formatPrice(student.classInfo.price, student.classInfo.currency) }}
                  </Badge>
                </div>
              </div>
              <Badge :variant="student.active ? 'default' : 'secondary'" class="shrink-0">
                {{ student.active ? 'Active' : 'Inactive' }}
              </Badge>
            </div>
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" class="pressable flex-1" as-child>
                <NuxtLink :to="`/admin/students/${student.id}`">
                  View
                </NuxtLink>
              </Button>
              <Button variant="outline" size="sm" class="pressable" @click="openEdit(student)">
                Edit
              </Button>
              <Button variant="ghost" size="sm" class="pressable" @click="toggleActive(student)">
                {{ student.active ? 'Deactivate' : 'Activate' }}
              </Button>
              <Button variant="ghost" size="sm" class="pressable text-destructive" @click="requestDeleteStudent(student)">
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>

        <MotionEmptyState
          v-if="filteredStudents.length === 0"
          key="empty-students-mobile"
          illustration="empty-students"
          card
          :description="search ? 'No students match your search.' : 'No students yet. Click Add Student to create one.'"
        />
      </TransitionGroup>

      <!-- Desktop table -->
      <Card class="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Class</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Telegram</TableHead>
              <TableHead>Status</TableHead>
              <TableHead class="text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <MotionTableSkeleton v-if="pending && !students" :columns="6" :rows="4" />
          <TransitionGroup
            v-else
            tag="tbody"
            name="list"
            data-slot="table-body"
            class="[&_tr:last-child]:border-0"
          >
            <TableRow v-for="student in filteredStudents" :key="student.id">
              <TableCell class="font-medium">
                <NuxtLink :to="`/admin/students/${student.id}`" class="hover:underline">
                  {{ student.full_name }}
                </NuxtLink>
              </TableCell>
              <TableCell>
                <Badge v-if="student.classInfo" variant="outline" class="font-normal">
                  {{ formatClassLabel(student.classInfo) }} · {{ formatPrice(student.classInfo.price, student.classInfo.currency) }}
                </Badge>
                <span v-else class="text-muted-foreground">—</span>
              </TableCell>
              <TableCell class="text-muted-foreground">
                {{ student.contact || '—' }}
              </TableCell>
              <TableCell class="text-muted-foreground">
                <template v-if="student.linkedUser">
                  {{ student.linkedUser.username ? `@${student.linkedUser.username}` : student.linkedUser.name || 'Linked' }}
                </template>
                <template v-else>
                  Not linked
                </template>
              </TableCell>
              <TableCell>
                <Badge :variant="student.active ? 'default' : 'secondary'">
                  {{ student.active ? 'Active' : 'Inactive' }}
                </Badge>
              </TableCell>
              <TableCell class="text-right">
                <div class="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" size="sm" class="pressable" as-child>
                    <NuxtLink :to="`/admin/students/${student.id}`">
                      View
                    </NuxtLink>
                  </Button>
                  <Button variant="outline" size="sm" class="pressable" @click="openEdit(student)">
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" class="pressable" @click="toggleActive(student)">
                    {{ student.active ? 'Deactivate' : 'Activate' }}
                  </Button>
                  <Button variant="ghost" size="sm" class="pressable text-destructive" @click="requestDeleteStudent(student)">
                    Delete
                  </Button>
                </div>
              </TableCell>
            </TableRow>
            <TableRow v-if="filteredStudents.length === 0" key="empty-students-desktop">
              <TableCell colspan="6">
                <MotionEmptyState
                  illustration="empty-students"
                  :description="search ? 'No students match your search.' : 'No students yet. Click Add Student to create one.'"
                />
              </TableCell>
            </TableRow>
          </TransitionGroup>
        </Table>
      </Card>
    </MotionReveal>

    <StudentsStudentFormDialog
      v-model:open="showAddDialog"
      :classes="classes ?? []"
      :saving="saving"
      @submit="addStudent"
    />

    <StudentsStudentFormDialog
      :open="Boolean(editingStudent)"
      :student="editingStudent"
      :classes="classes ?? []"
      :saving="saving"
      @update:open="val => { if (!val) editingStudent = null }"
      @submit="saveEdit"
    />

    <Dialog :open="Boolean(deletingStudent)" @update:open="val => { if (!val) deletingStudent = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove Student?</DialogTitle>
          <DialogDescription>
            Permanently remove <strong>{{ deletingStudent?.full_name }}</strong> and all their payment history.
          </DialogDescription>
        </DialogHeader>
        <label
          v-if="deletingStudent?.linkedUser"
          class="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
        >
          <input v-model="deleteAlsoUser" type="checkbox" class="size-4 rounded border-input accent-primary">
          <span>
            Also delete linked Telegram login account (<strong>{{ deletingStudent.linkedUser.username ? `@${deletingStudent.linkedUser.username}` : deletingStudent.linkedUser.name || 'Linked account' }}</strong>)
          </span>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deleting" @click="deletingStudent = null">
            Cancel
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deleting" @click="confirmDeleteStudent">
            {{ deleting ? 'Removing...' : 'Remove Student' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
