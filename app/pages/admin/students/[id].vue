<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

interface StudentDetailResponse {
  student: {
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
  attendanceHistory: Array<{
    id: string
    status: string
    sessionDate: string
    topic: string
  }>
  payments: Array<{
    id: string
    period: string
    amount: number
    currency: string
    status: string
    paid_at: string | null
    note: string | null
  }>
}

const route = useRoute()
const studentId = computed(() => String(route.params.id))

const { data, pending, error, refresh } = await useFetch<StudentDetailResponse>(() => `/api/students/${studentId.value}`)

const showEdit = ref(false)
const editName = ref('')
const editContact = ref('')
const saving = ref(false)

function openEdit() {
  if (!data.value)
    return
  editName.value = data.value.student.full_name
  editContact.value = data.value.student.contact || ''
  showEdit.value = true
}

async function saveEdit() {
  if (!editName.value.trim())
    return
  saving.value = true
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: {
        full_name: editName.value.trim(),
        contact: editContact.value.trim() || null,
      },
    })
    showEdit.value = false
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

async function toggleActive() {
  if (!data.value)
    return
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: { active: !data.value.student.active },
    })
    toast.success(data.value.student.active ? 'Student deactivated' : 'Student activated')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update status')
  }
}

async function deleteStudent() {
  try {
    await $fetch(`/api/students/${studentId.value}`, { method: 'DELETE' })
    toast.success('Student deleted')
    await navigateTo('/admin/students')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete student')
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <div v-if="pending" class="space-y-4">
      <Skeleton class="h-10 w-64" />
      <div class="grid gap-6 lg:grid-cols-2">
        <Skeleton class="h-56 w-full" />
        <Skeleton class="h-56 w-full" />
      </div>
    </div>

    <template v-else-if="data">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <Button variant="outline" size="icon" as-child>
            <NuxtLink to="/admin/students">
              <Icon name="i-lucide-arrow-left" class="size-4" />
            </NuxtLink>
          </Button>
          <div>
            <div class="flex items-center gap-2">
              <h1 class="text-2xl font-bold tracking-tight">
                {{ data.student.full_name }}
              </h1>
              <Badge :variant="data.student.active ? 'default' : 'secondary'">
                {{ data.student.active ? 'Active' : 'Inactive' }}
              </Badge>
            </div>
            <p class="text-sm text-muted-foreground">
              {{ data.student.contact || 'No contact on file' }}
              <template v-if="data.student.linkedUser">
                · Telegram: {{ data.student.linkedUser.username ? `@${data.student.linkedUser.username}` : data.student.linkedUser.name }}
              </template>
            </p>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" @click="openEdit">
            Edit Info
          </Button>
          <Button variant="outline" size="sm" @click="toggleActive">
            {{ data.student.active ? 'Deactivate' : 'Activate' }}
          </Button>
          <Button variant="destructive" size="sm" @click="deleteStudent">
            Delete
          </Button>
        </div>
      </div>

      <div class="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Attendance History</CardTitle>
            <CardDescription>Recorded class sessions</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Topic</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="row in data.attendanceHistory" :key="row.id">
                  <TableCell>{{ row.sessionDate }}</TableCell>
                  <TableCell class="text-muted-foreground">
                    {{ row.topic || '—' }}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" class="capitalize">
                      {{ row.status }}
                    </Badge>
                  </TableCell>
                </TableRow>
                <TableRow v-if="data.attendanceHistory.length === 0">
                  <TableCell colspan="3" class="py-6 text-center text-muted-foreground">
                    No attendance records yet.
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payment History</CardTitle>
            <CardDescription>Monthly tuition records</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="p in data.payments" :key="p.id">
                  <TableCell>{{ p.period.slice(0, 7) }}</TableCell>
                  <TableCell>${{ p.amount }} {{ p.currency }}</TableCell>
                  <TableCell>
                    <Badge :variant="p.status === 'paid' ? 'default' : 'destructive'" class="capitalize">
                      {{ p.status }}
                    </Badge>
                  </TableCell>
                </TableRow>
                <TableRow v-if="data.payments.length === 0">
                  <TableCell colspan="3" class="py-6 text-center text-muted-foreground">
                    No payment records yet.
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </template>

    <Dialog v-model:open="showEdit">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Student</DialogTitle>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="saveEdit">
          <div class="space-y-2">
            <Label for="detail-name">Full Name</Label>
            <Input id="detail-name" v-model="editName" required />
          </div>
          <div class="space-y-2">
            <Label for="detail-contact">Contact (optional)</Label>
            <Input id="detail-contact" v-model="editContact" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="showEdit = false">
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
