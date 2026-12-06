<script setup lang="ts">
import type { ClassDTO, StudentDetailDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const studentId = computed(() => String(route.params.id))
const { formatPrice, formatClassLabel } = useFormatters()

const { data, pending, error, refresh } = useInstantFetch<StudentDetailDTO>(
  () => `/api/students/${studentId.value}`,
  {
    key: computed(() => `student-${studentId.value}`),
    watch: [studentId],
  },
)
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['students', 'payments', 'classes'], () => {
  void refresh()
  void refreshClasses()
})

const showEdit = ref(false)
const saving = ref(false)
const showDeleteDialog = ref(false)
const deleteAlsoUser = ref(true)
const deleting = ref(false)

function openEdit() {
  if (!data.value)
    return
  showEdit.value = true
}

async function saveEdit(payload: { fullName: string, contact: string | null, classId: string | null }) {
  markLocalMutation()
  saving.value = true
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: {
        full_name: payload.fullName,
        contact: payload.contact,
        class_id: payload.classId,
      },
    })
    showEdit.value = false
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'payments'])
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

function requestDelete() {
  deleteAlsoUser.value = Boolean(data.value?.student.linkedUser)
  showDeleteDialog.value = true
}

async function confirmDeleteStudent() {
  const includeUser = Boolean(data.value?.student.linkedUser) && deleteAlsoUser.value
  deleting.value = true
  try {
    await $fetch(`/api/students/${studentId.value}${includeUser ? '?deleteUser=1' : ''}`, { method: 'DELETE' })
    showDeleteDialog.value = false
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'approvals', 'payments'])
    toast.success('Student deleted')
    await navigateTo('/admin/students')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete student')
  }
  finally {
    deleting.value = false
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
      <MotionPageHeader :title="data.student.full_name">
        <template #leading>
          <Button variant="outline" size="icon" class="pressable" as-child>
            <NuxtLink to="/admin/students">
              <Icon name="i-lucide-arrow-left" class="size-4" />
            </NuxtLink>
          </Button>
        </template>
        <template #badge>
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge :variant="data.student.active ? 'default' : 'secondary'">
              {{ data.student.active ? 'Active' : 'Inactive' }}
            </Badge>
            <Badge v-if="data.student.classInfo" variant="outline">
              {{ formatClassLabel(data.student.classInfo) }} · {{ formatPrice(data.student.classInfo.price, data.student.classInfo.currency) }}
            </Badge>
          </div>
        </template>
        <template #description>
          {{ data.student.contact || 'No contact on file' }}
          <template v-if="data.student.linkedUser">
            · Telegram: {{ data.student.linkedUser.username ? `@${data.student.linkedUser.username}` : data.student.linkedUser.name }}
          </template>
        </template>
        <template #actions>
          <Button variant="outline" size="sm" class="pressable" @click="openEdit">
            Edit Info
          </Button>
          <Button variant="outline" size="sm" class="pressable" @click="toggleActive">
            {{ data.student.active ? 'Deactivate' : 'Activate' }}
          </Button>
          <Button variant="destructive" size="sm" class="pressable" @click="requestDelete">
            Delete
          </Button>
        </template>
      </MotionPageHeader>

      <MotionReveal :delay="80">
        <Card class="motion-card overflow-hidden">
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
              <TransitionGroup
                tag="tbody"
                name="list"
                data-slot="table-body"
                class="[&_tr:last-child]:border-0"
              >
                <TableRow v-for="p in data.payments" :key="p.id">
                  <TableCell class="font-medium">
                    {{ p.period.slice(0, 7) }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    ${{ p.amount }} {{ p.currency }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    ${{ p.paid_amount }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    ${{ Math.max(0, Number((p.amount - p.paid_amount).toFixed(2))) }}
                  </TableCell>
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
                <TableRow v-if="data.payments.length === 0" key="empty-payment-history">
                  <TableCell colspan="6" class="py-6 text-center text-muted-foreground">
                    No payment records yet.
                  </TableCell>
                </TableRow>
              </TransitionGroup>
            </Table>
          </CardContent>
        </Card>
      </MotionReveal>
    </template>

    <StudentsStudentFormDialog
      v-model:open="showEdit"
      :student="data?.student"
      :classes="classes ?? []"
      :saving="saving"
      @submit="saveEdit"
    />

    <Dialog v-model:open="showDeleteDialog">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove Student?</DialogTitle>
          <DialogDescription>
            Permanently remove <strong>{{ data?.student.full_name }}</strong> and all their payment records.
          </DialogDescription>
        </DialogHeader>
        <label
          v-if="data?.student.linkedUser"
          class="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
        >
          <input v-model="deleteAlsoUser" type="checkbox" class="size-4 rounded border-input accent-primary">
          <span>
            Also delete linked Telegram login account (<strong>{{ data.student.linkedUser.username ? `@${data.student.linkedUser.username}` : data.student.linkedUser.name || 'Linked account' }}</strong>)
          </span>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deleting" @click="showDeleteDialog = false">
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
