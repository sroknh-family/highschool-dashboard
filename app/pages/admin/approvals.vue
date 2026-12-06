<script setup lang="ts">
import type { ApprovalsResponseDTO, AppUserDTO, ClassDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { formatDateTime, formatClassLabel } = useFormatters()
const { data, pending, error, refresh } = useInstantFetch<ApprovalsResponseDTO>('/api/approvals', {
  key: 'admin-approvals',
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['approvals', 'students', 'classes'], () => {
  void refresh()
  void refreshClasses()
})
const busyId = ref<string | null>(null)

const mobileCodeDialogOpen = ref(false)
const mobileCodeLoading = ref(false)
const mobileCode = ref('')
const mobileCodeExpiresAt = ref('')

const fillApproveUser = ref<AppUserDTO | null>(null)
const fillSaving = ref(false)

const deletingUser = ref<AppUserDTO | null>(null)
const deleteAlsoStudent = ref(true)
const deleting = ref(false)

const pendingUsers = computed(() => (data.value?.users ?? []).filter(u => u.status === 'pending'))
const otherUsers = computed(() => (data.value?.users ?? []).filter(u => u.status !== 'pending'))

function linkedStudentForUser(userId: string) {
  return (data.value?.students ?? []).find(s => s.app_user_id === userId)
}

function linkedStudentIdFor(userId: string): string {
  return linkedStudentForUser(userId)?.id || '__none__'
}

async function updateUser(
  userId: string,
  payload: { status?: 'pending' | 'approved' | 'rejected', role?: 'admin' | 'student', studentId?: string | null },
  successMessage: string,
) {
  markLocalMutation()
  const snapshot = data.value
    ? {
        ...data.value,
        users: data.value.users.map(u => ({ ...u })),
        students: data.value.students.map(s => ({ ...s })),
      }
    : null

  if (data.value) {
    data.value = {
      ...data.value,
      users: data.value.users.map(u =>
        u.id === userId
          ? {
              ...u,
              status: payload.status ?? u.status,
              role: payload.role ?? u.role,
            }
          : u,
      ),
      students: payload.studentId !== undefined
        ? data.value.students.map((s) => {
            if (s.app_user_id === userId && s.id !== payload.studentId)
              return { ...s, app_user_id: null }
            if (s.id === payload.studentId)
              return { ...s, app_user_id: userId }
            return s
          })
        : data.value.students,
    }
  }

  busyId.value = userId
  try {
    await $fetch(`/api/approvals/${userId}`, {
      method: 'PATCH',
      body: payload,
    })
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    notifyLiveChange(['approvals', 'students'])
    toast.success(successMessage)
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Action failed')
  }
  finally {
    busyId.value = null
  }
}

async function handleLinkChange(userId: string, value: unknown) {
  const raw = String(value || '__none__')
  const studentId = raw === '__none__' ? null : raw
  await updateUser(userId, { studentId }, studentId ? 'Linked to student record' : 'Unlinked student record')
}

function requestDeleteUser(user: AppUserDTO) {
  deletingUser.value = user
  deleteAlsoStudent.value = Boolean(linkedStudentForUser(user.id))
}

async function confirmDeleteUser() {
  const user = deletingUser.value
  if (!user)
    return

  markLocalMutation()
  const includeStudent = Boolean(linkedStudentForUser(user.id)) && deleteAlsoStudent.value
  const snapshot = data.value
    ? {
        ...data.value,
        users: data.value.users.map(u => ({ ...u })),
        students: data.value.students.map(s => ({ ...s })),
      }
    : null

  if (data.value) {
    data.value = {
      ...data.value,
      users: data.value.users.filter(u => u.id !== user.id),
      students: includeStudent
        ? data.value.students.filter(s => s.app_user_id !== user.id)
        : data.value.students.map(s => (s.app_user_id === user.id ? { ...s, app_user_id: null } : s)),
    }
  }

  deleting.value = true
  busyId.value = user.id
  try {
    await $fetch(`/api/approvals/${user.id}${includeStudent ? '?deleteStudent=1' : ''}`, { method: 'DELETE' })
    deletingUser.value = null
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('payments-')
    notifyLiveChange(['approvals', 'students', 'payments'])
    toast.success(`Deleted ${user.name || user.telegram_id}`)
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete user')
  }
  finally {
    deleting.value = false
    busyId.value = null
  }
}

async function requestMobileCode() {
  mobileCodeLoading.value = true
  mobileCodeDialogOpen.value = true
  try {
    const res = await $fetch<{ code: string, expiresAt: string }>('/api/auth/mobile-code/request', {
      method: 'POST',
    })
    mobileCode.value = res.code
    mobileCodeExpiresAt.value = res.expiresAt
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to generate login code')
    mobileCodeDialogOpen.value = false
  }
  finally {
    mobileCodeLoading.value = false
  }
}

async function copyMobileCode() {
  if (!mobileCode.value)
    return
  try {
    await navigator.clipboard.writeText(mobileCode.value)
    toast.success('Login code copied')
  }
  catch {
    toast.error('Unable to copy automatically — please select and copy the code')
  }
}

function openFillAndApprove(user: AppUserDTO) {
  fillApproveUser.value = user
}

function approveAsStudent(user: AppUserDTO) {
  if (linkedStudentForUser(user.id)) {
    void updateUser(user.id, { status: 'approved', role: 'student' }, 'Approved as student')
    return
  }
  openFillAndApprove(user)
}

async function submitFillAndApprove(payload: { userId: string, fullName: string, contact: string | null, classId: string | null }) {
  markLocalMutation()
  fillSaving.value = true
  try {
    await $fetch(`/api/approvals/${payload.userId}`, {
      method: 'PATCH',
      body: {
        status: 'approved',
        role: 'student',
        createStudent: {
          full_name: payload.fullName,
          contact: payload.contact,
          class_id: payload.classId,
        },
      },
    })
    toast.success(`Created student "${payload.fullName}" & approved account`)
    fillApproveUser.value = null
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('payments-')
    notifyLiveChange(['approvals', 'students', 'payments'])
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to create student and approve user')
  }
  finally {
    fillSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      title="Approvals"
      description="Approve or reject Telegram accounts and link student users to their student record."
    >
      <template #actions>
        <Button variant="outline" size="sm" class="pressable" @click="requestMobileCode">
          <Icon name="i-lucide-smartphone" class="mr-2 size-4" />
          Android App Code
        </Button>
        <Button variant="outline" size="sm" class="pressable" @click="refresh()">
          <Icon name="i-lucide-refresh-cw" class="mr-2 size-4" />
          Refresh
        </Button>
      </template>
    </MotionPageHeader>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load approvals</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <MotionReveal :delay="60">
      <Card class="overflow-hidden">
        <CardHeader>
          <CardTitle>Pending Requests (<MotionAnimatedNumber :value="pendingUsers.length" />)</CardTitle>
          <CardDescription>
            New Telegram users are blocked at /pending until approved here.
          </CardDescription>
        </CardHeader>

        <!-- Mobile pending cards -->
        <div class="space-y-3 p-4 pt-0 md:hidden">
          <MotionCardSkeleton v-if="pending && !data" :count="2" />
          <TransitionGroup v-else name="list" tag="div" class="flex flex-col gap-3">
            <Card v-for="u in pendingUsers" :key="u.id" class="motion-card">
              <CardContent class="space-y-3 p-4">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <p class="truncate font-medium">
                      {{ u.name || 'Unnamed User' }}
                    </p>
                    <p class="text-xs text-muted-foreground">
                      {{ u.username ? `@${u.username}` : 'No @username' }} · ID {{ u.telegram_id }}
                    </p>
                    <p class="mt-0.5 text-xs text-muted-foreground">
                      Requested {{ formatDateTime(u.created_at) }}
                    </p>
                  </div>
                  <Badge variant="secondary">
                    Pending
                  </Badge>
                </div>

                <Select
                  :model-value="linkedStudentIdFor(u.id)"
                  @update:model-value="val => handleLinkChange(u.id, val)"
                >
                  <SelectTrigger class="w-full">
                    <SelectValue placeholder="Link Student" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      Not linked
                    </SelectItem>
                    <SelectItem
                      v-for="st in (data?.students ?? [])"
                      :key="st.id"
                      :value="st.id"
                    >
                      {{ st.classInfo ? `${st.full_name} (${formatClassLabel(st.classInfo)})` : st.full_name }}
                    </SelectItem>
                  </SelectContent>
                </Select>

                <div class="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    class="pressable flex-1"
                    :disabled="busyId === u.id"
                    @click="openFillAndApprove(u)"
                  >
                    Fill Info & Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="approveAsStudent(u)"
                  >
                    Student
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'approved', role: 'admin' }, 'Approved as admin')"
                  >
                    Admin
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="requestDeleteUser(u)"
                  >
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
            <MotionEmptyState
              v-if="pendingUsers.length === 0"
              key="empty-pending-mobile"
              illustration="empty-approvals"
              description="No pending Telegram approvals."
            />
          </TransitionGroup>
        </div>

        <!-- Desktop pending table -->
        <Table class="hidden md:table">
          <TableHeader>
            <TableRow>
              <TableHead>Telegram User</TableHead>
              <TableHead>Telegram ID</TableHead>
              <TableHead>Link Student</TableHead>
              <TableHead>Requested</TableHead>
              <TableHead class="text-right">
                Decision
              </TableHead>
            </TableRow>
          </TableHeader>
          <MotionTableSkeleton v-if="pending && !data" :columns="5" :rows="3" />
          <TransitionGroup
            v-else
            tag="tbody"
            name="list"
            data-slot="table-body"
            class="[&_tr:last-child]:border-0"
          >
            <TableRow v-for="u in pendingUsers" :key="u.id">
              <TableCell class="font-medium">
                <div>{{ u.name || 'Unnamed User' }}</div>
                <div class="text-xs text-muted-foreground">
                  {{ u.username ? `@${u.username}` : 'No @username' }}
                </div>
              </TableCell>
              <TableCell class="font-mono text-xs">
                {{ u.telegram_id }}
              </TableCell>
              <TableCell>
                <Select
                  :model-value="linkedStudentIdFor(u.id)"
                  @update:model-value="val => handleLinkChange(u.id, val)"
                >
                  <SelectTrigger class="w-44">
                    <SelectValue placeholder="Select student" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      Not linked
                    </SelectItem>
                    <SelectItem
                      v-for="st in (data?.students ?? [])"
                      :key="st.id"
                      :value="st.id"
                    >
                      {{ st.classInfo ? `${st.full_name} (${formatClassLabel(st.classInfo)})` : st.full_name }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </TableCell>
              <TableCell class="text-muted-foreground">
                {{ formatDateTime(u.created_at) }}
              </TableCell>
              <TableCell class="text-right">
                <div class="flex flex-wrap justify-end gap-2">
                  <Button
                    size="sm"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="openFillAndApprove(u)"
                  >
                    Fill Info & Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="approveAsStudent(u)"
                  >
                    Approve Student
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'approved', role: 'admin' }, 'Approved as admin')"
                  >
                    Approve Admin
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'rejected' }, 'User rejected')"
                  >
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="requestDeleteUser(u)"
                  >
                    Delete
                  </Button>
                </div>
              </TableCell>
            </TableRow>
            <TableRow v-if="pendingUsers.length === 0" key="empty-pending">
              <TableCell colspan="5">
                <MotionEmptyState
                  illustration="empty-approvals"
                  description="No pending Telegram approvals."
                />
              </TableCell>
            </TableRow>
          </TransitionGroup>
        </Table>
      </Card>
    </MotionReveal>

    <MotionReveal :delay="120">
      <Card class="overflow-hidden">
        <CardHeader>
          <CardTitle>All Telegram Users (<MotionAnimatedNumber :value="otherUsers.length" />)</CardTitle>
          <CardDescription>
            Manage approved or rejected accounts. Rejecting or deleting an account revokes access immediately.
          </CardDescription>
        </CardHeader>

        <!-- Mobile all users cards -->
        <div class="space-y-3 p-4 pt-0 md:hidden">
          <MotionCardSkeleton v-if="pending && !data" :count="2" />
          <TransitionGroup v-else name="list" tag="div" class="flex flex-col gap-3">
            <Card v-for="u in otherUsers" :key="u.id" class="motion-card">
              <CardContent class="space-y-3 p-4">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <p class="truncate font-medium">
                        {{ u.name || 'Unnamed User' }}
                      </p>
                      <Badge v-if="u.id === data?.currentUserId" variant="outline">
                        You
                      </Badge>
                    </div>
                    <p class="text-xs text-muted-foreground">
                      {{ u.username ? `@${u.username}` : 'No @username' }} · {{ u.telegram_id }}
                    </p>
                  </div>
                  <div class="flex shrink-0 gap-1">
                    <Badge variant="secondary" class="capitalize">
                      {{ u.role }}
                    </Badge>
                    <Badge :variant="u.status === 'approved' ? 'default' : 'destructive'" class="capitalize">
                      {{ u.status }}
                    </Badge>
                  </div>
                </div>

                <Select
                  :model-value="linkedStudentIdFor(u.id)"
                  @update:model-value="val => handleLinkChange(u.id, val)"
                >
                  <SelectTrigger class="w-full">
                    <SelectValue placeholder="Link Student" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      Not linked
                    </SelectItem>
                    <SelectItem
                      v-for="st in (data?.students ?? [])"
                      :key="st.id"
                      :value="st.id"
                    >
                      {{ st.classInfo ? `${st.full_name} (${formatClassLabel(st.classInfo)})` : st.full_name }}
                    </SelectItem>
                  </SelectContent>
                </Select>

                <div v-if="u.id !== data?.currentUserId" class="flex flex-wrap gap-2">
                  <Button
                    v-if="u.status !== 'approved'"
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'approved' }, 'Account approved')"
                  >
                    Approve
                  </Button>
                  <Button
                    v-if="u.status === 'approved'"
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { role: u.role === 'admin' ? 'student' : 'admin' }, 'Role updated')"
                  >
                    {{ u.role === 'admin' ? 'Make Student' : 'Make Admin' }}
                  </Button>
                  <Button
                    v-if="u.status !== 'rejected'"
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'rejected' }, 'Access revoked')"
                  >
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="requestDeleteUser(u)"
                  >
                    Delete
                  </Button>
                </div>
                <p v-else class="text-xs text-muted-foreground">
                  Current admin account
                </p>
              </CardContent>
            </Card>
            <p v-if="(!pending || Boolean(data)) && otherUsers.length === 0" key="empty-other-mobile" class="py-4 text-center text-sm text-muted-foreground">
              No approved or rejected users yet.
            </p>
          </TransitionGroup>
        </div>

        <!-- Desktop all users table -->
        <Table class="hidden md:table">
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Linked Student</TableHead>
              <TableHead>Last Login</TableHead>
              <TableHead class="text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <MotionTableSkeleton v-if="pending && !data" :columns="6" :rows="3" />
          <TransitionGroup
            v-else
            tag="tbody"
            name="list"
            data-slot="table-body"
            class="[&_tr:last-child]:border-0"
          >
            <TableRow v-for="u in otherUsers" :key="u.id">
              <TableCell class="font-medium">
                <div class="flex items-center gap-2">
                  <span>{{ u.name || 'Unnamed User' }}</span>
                  <Badge v-if="u.id === data?.currentUserId" variant="outline">
                    You
                  </Badge>
                </div>
                <div class="text-xs text-muted-foreground">
                  {{ u.username ? `@${u.username}` : 'No @username' }} · {{ u.telegram_id }}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant="secondary" class="capitalize">
                  {{ u.role }}
                </Badge>
              </TableCell>
              <TableCell>
                <Badge :variant="u.status === 'approved' ? 'default' : 'destructive'" class="capitalize">
                  {{ u.status }}
                </Badge>
              </TableCell>
              <TableCell>
                <Select
                  :model-value="linkedStudentIdFor(u.id)"
                  @update:model-value="val => handleLinkChange(u.id, val)"
                >
                  <SelectTrigger class="w-44">
                    <SelectValue placeholder="Select student" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      Not linked
                    </SelectItem>
                    <SelectItem
                      v-for="st in (data?.students ?? [])"
                      :key="st.id"
                      :value="st.id"
                    >
                      {{ st.classInfo ? `${st.full_name} (${formatClassLabel(st.classInfo)})` : st.full_name }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </TableCell>
              <TableCell class="text-muted-foreground">
                {{ formatDateTime(u.last_login_at) }}
              </TableCell>
              <TableCell class="text-right">
                <div v-if="u.id !== data?.currentUserId" class="flex flex-wrap justify-end gap-2">
                  <Button
                    v-if="u.status !== 'approved'"
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'approved' }, 'Account approved')"
                  >
                    Approve
                  </Button>
                  <Button
                    v-if="u.status === 'approved'"
                    size="sm"
                    variant="outline"
                    class="pressable"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { role: u.role === 'admin' ? 'student' : 'admin' }, 'Role updated')"
                  >
                    {{ u.role === 'admin' ? 'Make Student' : 'Make Admin' }}
                  </Button>
                  <Button
                    v-if="u.status !== 'rejected'"
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="updateUser(u.id, { status: 'rejected' }, 'Access revoked')"
                  >
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="pressable text-destructive"
                    :disabled="busyId === u.id"
                    @click="requestDeleteUser(u)"
                  >
                    Delete
                  </Button>
                </div>
                <span v-else class="text-xs text-muted-foreground">Current admin</span>
              </TableCell>
            </TableRow>
            <TableRow v-if="(!pending || Boolean(data)) && otherUsers.length === 0" key="empty-other">
              <TableCell colspan="6" class="py-8 text-center text-muted-foreground">
                No approved or rejected users yet.
              </TableCell>
            </TableRow>
          </TransitionGroup>
        </Table>
      </Card>
    </MotionReveal>

    <ApprovalsMobileCodeDialog
      v-model:open="mobileCodeDialogOpen"
      :loading="mobileCodeLoading"
      :code="mobileCode"
      :expires-at="mobileCodeExpiresAt"
      @copy="copyMobileCode"
    />

    <ApprovalsFillApproveDialog
      :user="fillApproveUser"
      :classes="classes ?? []"
      :saving="fillSaving"
      @close="fillApproveUser = null"
      @submit="submitFillAndApprove"
    />

    <Dialog :open="Boolean(deletingUser)" @update:open="val => { if (!val) deletingUser = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete User Account?</DialogTitle>
          <DialogDescription>
            Remove <strong>{{ deletingUser?.name || deletingUser?.username || deletingUser?.telegram_id }}</strong> permanently. This immediately ends their login session.
          </DialogDescription>
        </DialogHeader>
        <label
          v-if="deletingUser && linkedStudentForUser(deletingUser.id)"
          class="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
        >
          <input v-model="deleteAlsoStudent" type="checkbox" class="size-4 rounded border-input accent-primary">
          <span>Also delete linked student record (<strong>{{ linkedStudentForUser(deletingUser.id)?.full_name }}</strong>) & payments</span>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deleting" @click="deletingUser = null">
            Cancel
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deleting" @click="confirmDeleteUser">
            {{ deleting ? 'Deleting...' : 'Delete Account' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
