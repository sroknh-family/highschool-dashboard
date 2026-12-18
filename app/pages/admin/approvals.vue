<script setup lang="ts">
import type { ApprovalsResponseDTO, AppUserDTO, ClassEnrollmentRequestDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t } = useLocale()
const { formatDateTime, formatClassLabel } = useFormatters()
const { data, pending, error, refresh } = useInstantFetch<ApprovalsResponseDTO>('/api/approvals', {
  key: 'admin-approvals',
})
const { data: classRequests, pending: loadingClassRequests, refresh: refreshClassRequests } = useInstantFetch<ClassEnrollmentRequestDTO[]>('/api/class-requests', {
  key: 'admin-class-requests',
})

useLiveTopics(['approvals', 'students', 'classes'], () => {
  void refresh()
  void refreshClassRequests()
})
const busyId = ref<string | null>(null)
const busyRequestId = ref<string | null>(null)

const mobileCodeDialogOpen = ref(false)
const mobileCodeLoading = ref(false)
const mobileCode = ref('')
const mobileCodeExpiresAt = ref('')

const deletingUser = ref<AppUserDTO | null>(null)
const deleteAlsoStudent = ref(true)
const deleting = ref(false)

const pendingUsers = computed(() => (data.value?.users ?? []).filter(u => u.status === 'pending'))
const otherUsers = computed(() => (data.value?.users ?? []).filter(u => u.status !== 'pending'))
const pendingClassRequests = computed(() => (classRequests.value ?? []).filter(r => r.status === 'pending'))
const reviewedClassRequests = computed(() => (classRequests.value ?? []).filter(r => r.status !== 'pending'))
const orderedClassRequests = computed(() => [...pendingClassRequests.value, ...reviewedClassRequests.value])

function linkedStudentForUser(userId: string) {
  return (data.value?.students ?? []).find(s => s.app_user_id === userId)
}

function linkedStudentIdFor(userId: string): string {
  return linkedStudentForUser(userId)?.id || '__none__'
}

function studentOptionLabel(st: ApprovalsResponseDTO['students'][number]): string {
  if (st.classes && st.classes.length > 0) {
    return `${st.full_name} (${st.classes.map(formatClassLabel).join(' + ')})`
  }
  if (st.classInfo) {
    return `${st.full_name} (${formatClassLabel(st.classInfo)})`
  }
  return st.full_name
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
    invalidateFetchCache('admin-class-requests')
    invalidateFetchCache('admin-pending-class-requests')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('student-')
    notifyLiveChange(['approvals', 'students', 'classes', 'payments'])
    void refresh()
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
    invalidateFetchCache('admin-class-requests')
    invalidateFetchCache('admin-pending-class-requests')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    notifyLiveChange(['approvals', 'students', 'classes', 'payments'])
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

function approveAsStudent(user: AppUserDTO) {
  void updateUser(user.id, { status: 'approved', role: 'student' }, 'Approved as student')
}

async function reviewClassRequest(req: ClassEnrollmentRequestDTO, status: 'approved' | 'rejected') {
  markLocalMutation()
  busyRequestId.value = req.id
  try {
    await $fetch(`/api/class-requests/${req.id}`, {
      method: 'PATCH',
      body: { status },
    })
    invalidateFetchCache('admin-class-requests')
    invalidateFetchCache('admin-pending-class-requests')
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-summary')
    if (req.student_id)
      invalidateFetchCache(`student-${req.student_id}`)
    notifyLiveChange(['approvals', 'students', 'classes', 'payments'])
    await Promise.all([refreshClassRequests(), refresh()])
    toast.success(status === 'approved' ? 'Student enrolled in class' : 'Class application rejected')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update class application')
  }
  finally {
    busyRequestId.value = null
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
        <Button variant="outline" size="sm" class="pressable" @click="refresh(); refreshClassRequests()">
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
      <Card class="motion-card overflow-hidden">
        <CardHeader>
          <CardTitle>Pending Requests (<MotionAnimatedNumber :value="pendingUsers.length" />)</CardTitle>
          <CardDescription>
            New Telegram users are blocked at /pending until approved here.
          </CardDescription>
        </CardHeader>

        <!-- Mobile pending cards -->
        <div class="space-y-3 p-4 pt-0 md:hidden">
          <Transition name="fade-swap" mode="out-in">
            <MotionCardSkeleton v-if="pending && !data" key="loading" :count="2" />
            <TransitionGroup v-else key="list" name="list" tag="div" class="flex flex-col gap-3">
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

                  <div v-if="u.role === 'admin'" class="text-xs text-muted-foreground">
                    Admin account (no student link required)
                  </div>
                  <div v-else class="space-y-2">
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
                          {{ studentOptionLabel(st) }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      v-if="u.status === 'approved' && !linkedStudentForUser(u.id)"
                      size="sm"
                      variant="secondary"
                      class="pressable w-full"
                      :disabled="busyId === u.id"
                      @click="approveAsStudent(u)"
                    >
                      Create Student Profile
                    </Button>
                  </div>

                  <div class="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      class="pressable flex-1"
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
                      Admin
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
                </CardContent>
              </Card>
              <MotionEmptyState
                v-if="pendingUsers.length === 0"
                key="empty-pending-mobile"
                illustration="empty-approvals"
                description="No pending Telegram approvals."
              />
            </TransitionGroup>
          </Transition>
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
          <Transition name="fade-swap" mode="out-in">
            <MotionTableSkeleton v-if="pending && !data" key="loading" :columns="5" :rows="3" />
            <TransitionGroup
              v-else
              key="rows"
              tag="tbody"
              name="list"
              data-slot="table-body"
              class="[&_tr:last-child]:border-0"
            >
              <TableRow v-for="u in pendingUsers" :key="u.id" class="motion-row">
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
                  <span v-if="u.role === 'admin'" class="text-xs text-muted-foreground">
                    Admin account
                  </span>
                  <div v-else class="flex flex-wrap items-center gap-2">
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
                          {{ studentOptionLabel(st) }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      v-if="u.status === 'approved' && !linkedStudentForUser(u.id)"
                      size="sm"
                      variant="secondary"
                      class="pressable"
                      :disabled="busyId === u.id"
                      @click="approveAsStudent(u)"
                    >
                      Create Student
                    </Button>
                  </div>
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
          </Transition>
        </Table>
      </Card>
    </MotionReveal>

    <MotionReveal id="class-requests" :delay="90">
      <Card class="motion-card overflow-hidden">
        <CardHeader>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>
                {{ t('approvals.classRequests') }} (<MotionAnimatedNumber :value="pendingClassRequests.length" /> pending)
              </CardTitle>
              <CardDescription>
                Approved students can apply to join a class from their portal. Approve a request to enroll them.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <!-- Mobile class request cards -->
        <div class="space-y-3 p-4 pt-0 md:hidden">
          <Transition name="fade-swap" mode="out-in">
            <MotionCardSkeleton v-if="loadingClassRequests && !classRequests" key="loading" :count="2" />
            <TransitionGroup v-else key="list" name="list" tag="div" class="flex flex-col gap-3">
              <Card v-for="req in orderedClassRequests" :key="req.id" class="motion-card">
                <CardContent class="space-y-3 p-4">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <NuxtLink
                        v-if="req.student_id"
                        :to="`/admin/students/${req.student_id}`"
                        class="block truncate font-medium hover:underline"
                      >
                        {{ req.studentName || req.telegramName || 'Student' }}
                      </NuxtLink>
                      <p v-else class="truncate font-medium">
                        {{ req.studentName || req.telegramName || 'Student' }}
                      </p>
                      <p class="text-xs text-muted-foreground">
                        <span v-if="req.studentCode" class="font-mono">{{ req.studentCode }} · </span>
                        {{ req.telegramUsername ? `@${req.telegramUsername}` : (req.telegramName || 'Telegram user') }}
                      </p>
                    </div>
                    <Badge
                      :variant="req.status === 'approved' ? 'default' : req.status === 'pending' ? 'secondary' : req.status === 'rejected' ? 'destructive' : 'outline'"
                      class="shrink-0 capitalize"
                    >
                      {{ req.status }}
                    </Badge>
                  </div>

                  <div class="rounded-md bg-muted/40 p-2.5 text-xs">
                    <p class="font-medium text-foreground">
                      {{ req.classInfo ? formatClassLabel(req.classInfo) : 'Unknown Class' }}
                    </p>
                    <p v-if="req.currentClasses && req.currentClasses.length > 0" class="mt-0.5 text-[11px] text-muted-foreground">
                      Studying: {{ req.currentClasses.map(c => formatClassLabel(c)).join(', ') }}
                    </p>
                    <p v-if="req.note" class="mt-1 text-muted-foreground">
                      "{{ req.note }}"
                    </p>
                    <p class="mt-1 text-[11px] text-muted-foreground">
                      Applied {{ formatDateTime(req.created_at) }}
                    </p>
                  </div>

                  <div v-if="req.status === 'pending'" class="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      class="pressable flex-1"
                      :disabled="busyRequestId === req.id"
                      @click="reviewClassRequest(req, 'approved')"
                    >
                      {{ t('approvals.approveEnroll') }}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      class="pressable text-destructive"
                      :disabled="busyRequestId === req.id"
                      @click="reviewClassRequest(req, 'rejected')"
                    >
                      Reject
                    </Button>
                  </div>
                </CardContent>
              </Card>
              <p v-if="(!loadingClassRequests || Boolean(classRequests)) && orderedClassRequests.length === 0" key="empty-class-req-mobile" class="py-4 text-center text-sm text-muted-foreground">
                No class enrollment applications yet.
              </p>
            </TransitionGroup>
          </Transition>
        </div>

        <!-- Desktop class requests table -->
        <Table class="hidden md:table">
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Requested Class</TableHead>
              <TableHead>Note</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Applied</TableHead>
              <TableHead class="text-right">
                Decision
              </TableHead>
            </TableRow>
          </TableHeader>
          <Transition name="fade-swap" mode="out-in">
            <MotionTableSkeleton v-if="loadingClassRequests && !classRequests" key="loading" :columns="6" :rows="2" />
            <TransitionGroup
              v-else
              key="rows"
              tag="tbody"
              name="list"
              data-slot="table-body"
              class="[&_tr:last-child]:border-0"
            >
              <TableRow v-for="req in orderedClassRequests" :key="req.id" class="motion-row">
                <TableCell class="font-medium">
                  <NuxtLink
                    v-if="req.student_id"
                    :to="`/admin/students/${req.student_id}`"
                    class="hover:underline"
                  >
                    {{ req.studentName || req.telegramName || 'Student' }}
                  </NuxtLink>
                  <div v-else>
                    {{ req.studentName || req.telegramName || 'Student' }}
                  </div>
                  <div class="text-xs text-muted-foreground">
                    <span v-if="req.studentCode" class="font-mono">{{ req.studentCode }} · </span>
                    {{ req.telegramUsername ? `@${req.telegramUsername}` : (req.telegramName || 'Telegram user') }}
                  </div>
                </TableCell>
                <TableCell>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Badge v-if="req.classInfo" variant="outline">
                      {{ formatClassLabel(req.classInfo) }}
                    </Badge>
                    <span v-else class="text-xs text-muted-foreground">Unknown Class</span>
                  </div>
                  <div v-if="req.currentClasses && req.currentClasses.length > 0" class="mt-0.5 text-[11px] text-muted-foreground">
                    Studying: {{ req.currentClasses.map(c => formatClassLabel(c)).join(', ') }}
                  </div>
                </TableCell>
                <TableCell class="max-w-xs truncate text-xs text-muted-foreground">
                  {{ req.note || '—' }}
                </TableCell>
                <TableCell>
                  <Badge
                    :variant="req.status === 'approved' ? 'default' : req.status === 'pending' ? 'secondary' : req.status === 'rejected' ? 'destructive' : 'outline'"
                    class="capitalize"
                  >
                    {{ req.status }}
                  </Badge>
                </TableCell>
                <TableCell class="text-muted-foreground">
                  {{ formatDateTime(req.created_at) }}
                </TableCell>
                <TableCell class="text-right">
                  <div v-if="req.status === 'pending'" class="flex flex-wrap justify-end gap-2">
                    <Button
                      size="sm"
                      class="pressable"
                      :disabled="busyRequestId === req.id"
                      @click="reviewClassRequest(req, 'approved')"
                    >
                      {{ t('approvals.approveEnroll') }}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      class="pressable text-destructive"
                      :disabled="busyRequestId === req.id"
                      @click="reviewClassRequest(req, 'rejected')"
                    >
                      Reject
                    </Button>
                  </div>
                  <span v-else class="text-xs text-muted-foreground">
                    {{ req.reviewed_at ? formatDateTime(req.reviewed_at) : 'Reviewed' }}
                  </span>
                </TableCell>
              </TableRow>
              <TableRow v-if="(!loadingClassRequests || Boolean(classRequests)) && orderedClassRequests.length === 0" key="empty-class-req-desktop">
                <TableCell colspan="6" class="py-8 text-center text-muted-foreground">
                  No class enrollment applications yet.
                </TableCell>
              </TableRow>
            </TransitionGroup>
          </Transition>
        </Table>
      </Card>
    </MotionReveal>

    <MotionReveal :delay="120">
      <Card class="motion-card overflow-hidden">
        <CardHeader>
          <CardTitle>All Telegram Users (<MotionAnimatedNumber :value="otherUsers.length" />)</CardTitle>
          <CardDescription>
            Manage approved or rejected accounts. Rejecting or deleting an account revokes access immediately.
          </CardDescription>
        </CardHeader>

        <!-- Mobile all users cards -->
        <div class="space-y-3 p-4 pt-0 md:hidden">
          <Transition name="fade-swap" mode="out-in">
            <MotionCardSkeleton v-if="pending && !data" key="loading" :count="2" />
            <TransitionGroup v-else key="list" name="list" tag="div" class="flex flex-col gap-3">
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

                  <div v-if="u.role === 'admin'" class="text-xs text-muted-foreground">
                    Admin account (no student link required)
                  </div>
                  <div v-else class="space-y-2">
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
                          {{ studentOptionLabel(st) }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      v-if="u.status === 'approved' && !linkedStudentForUser(u.id)"
                      size="sm"
                      variant="secondary"
                      class="pressable w-full"
                      :disabled="busyId === u.id"
                      @click="approveAsStudent(u)"
                    >
                      Create Student Profile
                    </Button>
                  </div>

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
          </Transition>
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
          <Transition name="fade-swap" mode="out-in">
            <MotionTableSkeleton v-if="pending && !data" key="loading" :columns="6" :rows="3" />
            <TransitionGroup
              v-else
              key="rows"
              tag="tbody"
              name="list"
              data-slot="table-body"
              class="[&_tr:last-child]:border-0"
            >
              <TableRow v-for="u in otherUsers" :key="u.id" class="motion-row">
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
                  <span v-if="u.role === 'admin'" class="text-xs text-muted-foreground">
                    Admin account
                  </span>
                  <div v-else class="flex flex-wrap items-center gap-2">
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
                          {{ studentOptionLabel(st) }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      v-if="u.status === 'approved' && !linkedStudentForUser(u.id)"
                      size="sm"
                      variant="secondary"
                      class="pressable"
                      :disabled="busyId === u.id"
                      @click="approveAsStudent(u)"
                    >
                      Create Student
                    </Button>
                  </div>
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
          </Transition>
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
