<script setup lang="ts">
import type { StudentDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const search = ref('')
const showAddDialog = ref(false)
const newStudentName = ref('')
const newStudentContact = ref('')
const saving = ref(false)

const editingStudent = ref<StudentDTO | null>(null)
const editName = ref('')
const editContact = ref('')

const { data: students, pending, error, refresh } = useInstantFetch<StudentDTO[]>('/api/students', {
  key: 'admin-students',
})

useLiveTopics(['students', 'approvals'], () => refresh())

const filteredStudents = computed(() => {
  const list = students.value ?? []
  const q = search.value.trim().toLowerCase()
  if (!q)
    return list
  return list.filter(s =>
    s.full_name.toLowerCase().includes(q)
    || (s.contact || '').toLowerCase().includes(q)
    || (s.linkedUser?.username || '').toLowerCase().includes(q),
  )
})

async function addStudent() {
  if (!newStudentName.value.trim())
    return
  saving.value = true
  try {
    await $fetch('/api/students', {
      method: 'POST',
      body: {
        full_name: newStudentName.value.trim(),
        contact: newStudentContact.value.trim() || null,
      },
    })
    newStudentName.value = ''
    newStudentContact.value = ''
    showAddDialog.value = false
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students'])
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
  editName.value = student.full_name
  editContact.value = student.contact || ''
}

async function saveEdit() {
  if (!editingStudent.value || !editName.value.trim())
    return
  saving.value = true
  try {
    await $fetch(`/api/students/${editingStudent.value.id}`, {
      method: 'PATCH',
      body: {
        full_name: editName.value.trim(),
        contact: editContact.value.trim() || null,
      },
    })
    invalidateFetchCache(`student-${editingStudent.value.id}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students'])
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

async function deleteStudent(student: StudentDTO) {
  const snapshot = students.value ? students.value.map(s => ({ ...s })) : null
  if (students.value) {
    students.value = students.value.filter(s => s.id !== student.id)
  }

  try {
    await $fetch(`/api/students/${student.id}`, { method: 'DELETE' })
    invalidateFetchCache(`student-${student.id}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students'])
    toast.success(`Deleted ${student.full_name}`)
  }
  catch (err: any) {
    if (snapshot)
      students.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete student')
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">
          Students
        </h1>
        <p class="text-sm text-muted-foreground">
          Manage your class roster, minimal contact info, and active status.
        </p>
      </div>
      <Button class="pressable" @click="showAddDialog = true">
        <Icon name="i-lucide-plus" class="mr-2 size-4" />
        Add Student
      </Button>
    </div>

    <div class="flex items-center gap-3">
      <Input
        v-model="search"
        placeholder="Search students by name, contact, or @username..."
        class="max-w-sm"
      />
    </div>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load students</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <!-- Mobile cards -->
    <div v-if="pending && !students" class="space-y-3 md:hidden">
      <Skeleton v-for="i in 3" :key="i" class="h-28 w-full rounded-xl" />
    </div>

    <TransitionGroup
      v-else
      name="list"
      tag="div"
      class="flex flex-col gap-3 md:hidden"
    >
      <Card v-for="student in filteredStudents" :key="student.id">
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
            <Button variant="ghost" size="sm" class="pressable text-destructive" @click="deleteStudent(student)">
              Delete
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card v-if="filteredStudents.length === 0" key="empty-students-mobile">
        <CardContent class="flex flex-col items-center gap-3 py-10 text-center">
          <MotionStateIllustration name="empty-students" size="lg" />
          <p class="text-sm text-muted-foreground">
            {{ search ? 'No students match your search.' : 'No students yet. Click Add Student to create one.' }}
          </p>
        </CardContent>
      </Card>
    </TransitionGroup>

    <!-- Desktop table -->
    <Card class="hidden overflow-hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Contact</TableHead>
            <TableHead>Telegram</TableHead>
            <TableHead>Status</TableHead>
            <TableHead class="text-right">
              Actions
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody v-if="pending && !students">
          <TableRow>
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              Loading students...
            </TableCell>
          </TableRow>
        </TableBody>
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
                <Button variant="ghost" size="sm" class="pressable text-destructive" @click="deleteStudent(student)">
                  Delete
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="filteredStudents.length === 0" key="empty-students-desktop">
            <TableCell colspan="5" class="py-10 text-center">
              <div class="flex flex-col items-center gap-3">
                <MotionStateIllustration name="empty-students" size="lg" />
                <p class="text-sm text-muted-foreground">
                  {{ search ? 'No students match your search.' : 'No students yet. Click Add Student to create one.' }}
                </p>
              </div>
            </TableCell>
          </TableRow>
        </TransitionGroup>
      </Table>
    </Card>

    <Dialog v-model:open="showAddDialog">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Student</DialogTitle>
          <DialogDescription>
            Collect only minimal info needed for class management.
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="addStudent">
          <div class="space-y-2">
            <Label for="student-name">Full Name</Label>
            <Input id="student-name" v-model="newStudentName" placeholder="e.g. Alice Nguyen" required />
          </div>
          <div class="space-y-2">
            <Label for="student-contact">Contact (optional)</Label>
            <Input id="student-contact" v-model="newStudentContact" placeholder="e.g. Parent phone" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="showAddDialog = false">
              Cancel
            </Button>
            <Button type="submit" :disabled="saving">
              {{ saving ? 'Saving...' : 'Save Student' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(editingStudent)" @update:open="val => { if (!val) editingStudent = null }">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Student</DialogTitle>
          <DialogDescription>
            Update student name or optional contact.
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="saveEdit">
          <div class="space-y-2">
            <Label for="edit-student-name">Full Name</Label>
            <Input id="edit-student-name" v-model="editName" required />
          </div>
          <div class="space-y-2">
            <Label for="edit-student-contact">Contact (optional)</Label>
            <Input id="edit-student-contact" v-model="editContact" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="editingStudent = null">
              Cancel
            </Button>
            <Button type="submit" :disabled="saving">
              {{ saving ? 'Saving...' : 'Save Changes' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
