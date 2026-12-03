<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

interface StudentRow {
  id: string
  full_name: string
  contact: string | null
  active: boolean
  app_user_id: string | null
  created_at: string
  linkedUser: {
    id: string
    name: string | null
    username: string | null
    status: string
  } | null
}

const search = ref('')
const showAddDialog = ref(false)
const newStudentName = ref('')
const newStudentContact = ref('')
const saving = ref(false)

const editingStudent = ref<StudentRow | null>(null)
const editName = ref('')
const editContact = ref('')

const { data: students, pending, error, refresh } = await useFetch<StudentRow[]>('/api/students')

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

function openEdit(student: StudentRow) {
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

async function toggleActive(student: StudentRow) {
  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PATCH',
      body: { active: !student.active },
    })
    toast.success(student.active ? 'Student deactivated' : 'Student activated')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update student status')
  }
}

async function deleteStudent(student: StudentRow) {
  try {
    await $fetch(`/api/students/${student.id}`, { method: 'DELETE' })
    toast.success(`Deleted ${student.full_name}`)
    await refresh()
  }
  catch (err: any) {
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
      <Button @click="showAddDialog = true">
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
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card>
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
        <TableBody>
          <TableRow v-if="pending">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              Loading students...
            </TableCell>
          </TableRow>
          <TableRow v-for="student in filteredStudents" v-else :key="student.id">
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
                <Button variant="outline" size="sm" as-child>
                  <NuxtLink :to="`/admin/students/${student.id}`">
                    View
                  </NuxtLink>
                </Button>
                <Button variant="outline" size="sm" @click="openEdit(student)">
                  Edit
                </Button>
                <Button variant="ghost" size="sm" @click="toggleActive(student)">
                  {{ student.active ? 'Deactivate' : 'Activate' }}
                </Button>
                <Button variant="ghost" size="sm" class="text-destructive" @click="deleteStudent(student)">
                  Delete
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="!pending && filteredStudents.length === 0">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              {{ search ? 'No students match your search.' : 'No students yet. Click Add Student to create one.' }}
            </TableCell>
          </TableRow>
        </TableBody>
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
