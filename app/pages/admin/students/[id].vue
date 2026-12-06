<script setup lang="ts">
import type { StudentDetailDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const studentId = computed(() => String(route.params.id))

const { data, pending, error, refresh } = useInstantFetch<StudentDetailDTO>(
  () => `/api/students/${studentId.value}`,
  {
    key: computed(() => `student-${studentId.value}`),
    watch: [studentId],
  },
)

useLiveTopics(['students', 'payments'], () => refresh())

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
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students'])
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
  const prevActive = data.value.student.active
  const nextActive = !prevActive
  data.value = {
    ...data.value,
    student: { ...data.value.student, active: nextActive },
  }
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: { active: nextActive },
    })
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students'])
    toast.success(nextActive ? 'Student activated' : 'Student deactivated')
  }
  catch (err: any) {
    if (data.value) {
      data.value = {
        ...data.value,
        student: { ...data.value.student, active: prevActive },
      }
    }
    toast.error(err?.data?.message || 'Failed to update status')
  }
}

async function deleteStudent() {
  try {
    await $fetch(`/api/students/${studentId.value}`, { method: 'DELETE' })
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students'])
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

    <div v-if="pending && !data" class="space-y-4">
      <Skeleton class="h-10 w-64" />
      <Skeleton class="h-56 w-full" />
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

      <Card class="overflow-hidden">
        <CardHeader class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Payment History</CardTitle>
            <CardDescription>Monthly tuition records (including partial payments)</CardDescription>
          </div>
          <Button variant="outline" size="sm" class="pressable w-fit" as-child>
            <NuxtLink to="/admin/payments">
              Manage Payments
            </NuxtLink>
          </Button>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead>Fee</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead>Remaining</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="p in data.payments" :key="p.id">
                <TableCell class="font-medium">
                  {{ p.period.slice(0, 7) }}
                </TableCell>
                <TableCell>${{ p.amount }} {{ p.currency }}</TableCell>
                <TableCell>${{ p.paid_amount }}</TableCell>
                <TableCell>${{ Math.max(0, Number((p.amount - p.paid_amount).toFixed(2))) }}</TableCell>
                <TableCell>
                  <Badge
                    :variant="p.status === 'paid' ? 'default' : p.status === 'partial' ? 'secondary' : 'destructive'"
                    class="capitalize"
                  >
                    {{ p.status }}
                  </Badge>
                </TableCell>
                <TableCell class="text-muted-foreground">
                  {{ p.note || '—' }}
                </TableCell>
              </TableRow>
              <TableRow v-if="data.payments.length === 0">
                <TableCell colspan="6" class="py-6 text-center text-muted-foreground">
                  No payment records yet.
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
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
