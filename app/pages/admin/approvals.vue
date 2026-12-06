<script setup lang="ts">
import type { ApprovalsResponseDTO, AppUserDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { formatDateTime } = useFormatters()
const { data, pending, error, refresh } = useInstantFetch<ApprovalsResponseDTO>('/api/approvals', {
  key: 'admin-approvals',
})

useLiveTopics(['approvals', 'students'], () => refresh())
const busyId = ref<string | null>(null)

const mobileCodeDialogOpen = ref(false)
const mobileCodeLoading = ref(false)
const mobileCode = ref('')
const mobileCodeExpiresAt = ref('')

const fillApproveUser = ref<AppUserDTO | null>(null)
const fillFullName = ref('')
const fillContact = ref('')
const fillSaving = ref(false)

const pendingUsers = computed(() => (data.value?.users ?? []).filter(u => u.status === 'pending'))
const otherUsers = computed(() => (data.value?.users ?? []).filter(u => u.status !== 'pending'))

function linkedStudentIdFor(userId: string): string {
  const match = (data.value?.students ?? []).find(s => s.app_user_id === userId)
  return match?.id || '__none__'
}

async function updateUser(
  userId: string,
  payload: { status?: 'pending' | 'approved' | 'rejected', role?: 'admin' | 'student', studentId?: string | null },
  successMessage: string,
) {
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

async function deleteUser(user: AppUserDTO) {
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
      students: data.value.students.map(s =>
        s.app_user_id === user.id ? { ...s, app_user_id: null } : s,
      ),
    }
  }

  busyId.value = user.id
  try {
    await $fetch(`/api/approvals/${user.id}`, { method: 'DELETE' })
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    notifyLiveChange(['approvals', 'students'])
    toast.success(`Deleted ${user.name || user.telegram_id}`)
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete user')
  }
  finally {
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
  fillFullName.value = user.name || (user.username ? `@${user.username}` : '')
  fillContact.value = user.username ? `@${user.username}` : ''
}

async function submitFillAndApprove() {
  if (!fillApproveUser.value || !fillFullName.value.trim())
    return
  fillSaving.value = true
  try {
    await $fetch(`/api/approvals/${fillApproveUser.value.id}`, {
      method: 'PATCH',
      body: {
        status: 'approved',
        role: 'student',
        createStudent: {
          full_name: fillFullName.value.trim(),
          contact: fillContact.value.trim() || null,
        },
      },
    })
    toast.success(`Created student "${fillFullName.value.trim()}" & approved account`)
    fillApproveUser.value = null
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('payments-')
    notifyLiveChange(['approvals', 'students'])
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
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">
          Approvals
        </h1>
        <p class="text-sm text-muted-foreground">
          Approve or reject Telegram accounts and link student users to their student record.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" class="pressable" @click="requestMobileCode">
          <Icon name="i-lucide-smartphone" class="mr-2 size-4" />
          Android App Code
        </Button>
        <Button variant="outline" size="sm" class="pressable" @click="refresh()">
          <Icon name="i-lucide-refresh-cw" class="mr-2 size-4" />
          Refresh
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load approvals</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card class="overflow-hidden">
      <CardHeader>
        <CardTitle>Pending Requests (<MotionAnimatedNumber :value="pendingUsers.length" />)</CardTitle>
        <CardDescription>
          New Telegram users are blocked at /pending until approved here.
        </CardDescription>
      </CardHeader>
      <Table>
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
        <TableBody v-if="pending && !data">
          <TableRow>
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              Loading requests...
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
                    {{ st.full_name }}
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
                  @click="updateUser(u.id, { status: 'approved', role: 'student' }, 'Approved as student')"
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
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="pendingUsers.length === 0" key="empty-pending">
            <TableCell colspan="5" class="py-10 text-center">
              <div class="flex flex-col items-center gap-3">
                <MotionStateIllustration name="empty-approvals" size="lg" />
                <p class="text-sm text-muted-foreground">
                  No pending Telegram approvals.
                </p>
              </div>
            </TableCell>
          </TableRow>
        </TransitionGroup>
      </Table>
    </Card>

    <Card class="overflow-hidden">
      <CardHeader>
        <CardTitle>All Telegram Users ({{ otherUsers.length }})</CardTitle>
        <CardDescription>
          Manage approved or rejected accounts. Rejecting an account revokes access immediately.
        </CardDescription>
      </CardHeader>
      <Table>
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
        <TableBody>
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
                    {{ st.full_name }}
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
                  :disabled="busyId === u.id"
                  @click="updateUser(u.id, { status: 'approved' }, 'Account approved')"
                >
                  Approve
                </Button>
                <Button
                  v-if="u.status === 'approved'"
                  size="sm"
                  variant="outline"
                  :disabled="busyId === u.id"
                  @click="updateUser(u.id, { role: u.role === 'admin' ? 'student' : 'admin' }, 'Role updated')"
                >
                  {{ u.role === 'admin' ? 'Make Student' : 'Make Admin' }}
                </Button>
                <Button
                  v-if="u.status !== 'rejected'"
                  size="sm"
                  variant="ghost"
                  class="text-destructive"
                  :disabled="busyId === u.id"
                  @click="updateUser(u.id, { status: 'rejected' }, 'Access revoked')"
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  class="text-destructive"
                  :disabled="busyId === u.id"
                  @click="deleteUser(u)"
                >
                  Delete
                </Button>
              </div>
              <span v-else class="text-xs text-muted-foreground">Current admin</span>
            </TableCell>
          </TableRow>
          <TableRow v-if="(!pending || Boolean(data)) && otherUsers.length === 0">
            <TableCell colspan="6" class="py-8 text-center text-muted-foreground">
              No approved or rejected users yet.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>

    <Dialog v-model:open="mobileCodeDialogOpen">
      <DialogContent class="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Android Admin App Code</DialogTitle>
          <DialogDescription>
            Enter this code in the Class Admin Android app (or send /app to your Telegram bot). Valid for ~5–10 minutes.
          </DialogDescription>
        </DialogHeader>
        <div class="flex flex-col items-center gap-3 py-2">
          <Skeleton v-if="mobileCodeLoading" class="h-12 w-48" />
          <template v-else>
            <div class="rounded-lg border bg-muted px-5 py-3 font-mono text-2xl font-bold tracking-widest">
              {{ mobileCode }}
            </div>
            <p v-if="mobileCodeExpiresAt" class="text-xs text-muted-foreground">
              Expires {{ formatDateTime(mobileCodeExpiresAt) }}
            </p>
          </template>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" @click="mobileCodeDialogOpen = false">
            Close
          </Button>
          <Button type="button" :disabled="mobileCodeLoading || !mobileCode" @click="copyMobileCode">
            <Icon name="i-lucide-copy" class="mr-2 size-4" />
            Copy Code
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(fillApproveUser)" @update:open="val => { if (!val) fillApproveUser = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Fill Student Info & Approve</DialogTitle>
          <DialogDescription>
            Create a student record for {{ fillApproveUser?.name || fillApproveUser?.username || fillApproveUser?.telegram_id }} and approve their account in one step.
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="submitFillAndApprove">
          <div class="space-y-2">
            <Label for="fill-student-name">Student Full Name</Label>
            <Input id="fill-student-name" v-model="fillFullName" placeholder="e.g. Sokha Dara" required />
          </div>
          <div class="space-y-2">
            <Label for="fill-student-contact">Contact (optional)</Label>
            <Input id="fill-student-contact" v-model="fillContact" placeholder="Phone number or @username" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="fillApproveUser = null">
              Cancel
            </Button>
            <Button type="submit" :disabled="fillSaving">
              {{ fillSaving ? 'Saving...' : 'Create & Approve' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
