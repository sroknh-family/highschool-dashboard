<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

interface AppUserRow {
  id: string
  telegram_id: number
  name: string | null
  username: string | null
  photo_url: string | null
  role: 'admin' | 'student'
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
  last_login_at: string | null
}

interface StudentLinkOption {
  id: string
  full_name: string
  active: boolean
  app_user_id: string | null
}

interface ApprovalsResponse {
  currentUserId: string
  users: AppUserRow[]
  students: StudentLinkOption[]
}

const { data, pending, error, refresh } = await useFetch<ApprovalsResponse>('/api/approvals')
const busyId = ref<string | null>(null)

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
  busyId.value = userId
  try {
    await $fetch(`/api/approvals/${userId}`, {
      method: 'PATCH',
      body: payload,
    })
    toast.success(successMessage)
    await refresh()
  }
  catch (err: any) {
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

async function deleteUser(user: AppUserRow) {
  busyId.value = user.id
  try {
    await $fetch(`/api/approvals/${user.id}`, { method: 'DELETE' })
    toast.success(`Deleted ${user.name || user.telegram_id}`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete user')
  }
  finally {
    busyId.value = null
  }
}

function formatDate(iso: string | null) {
  if (!iso)
    return '—'
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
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
      <Button variant="outline" size="sm" @click="refresh()">
        <Icon name="i-lucide-refresh-cw" class="mr-2 size-4" />
        Refresh
      </Button>
    </div>

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card>
      <CardHeader>
        <CardTitle>Pending Requests ({{ pendingUsers.length }})</CardTitle>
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
        <TableBody>
          <TableRow v-if="pending">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              Loading requests...
            </TableCell>
          </TableRow>
          <TableRow v-for="u in pendingUsers" v-else :key="u.id">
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
              {{ formatDate(u.created_at) }}
            </TableCell>
            <TableCell class="text-right">
              <div class="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  :disabled="busyId === u.id"
                  @click="updateUser(u.id, { status: 'approved', role: 'student' }, 'Approved as student')"
                >
                  Approve Student
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  :disabled="busyId === u.id"
                  @click="updateUser(u.id, { status: 'approved', role: 'admin' }, 'Approved as admin')"
                >
                  Approve Admin
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  class="text-destructive"
                  :disabled="busyId === u.id"
                  @click="updateUser(u.id, { status: 'rejected' }, 'User rejected')"
                >
                  Reject
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="!pending && pendingUsers.length === 0">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              No pending Telegram approvals.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>

    <Card>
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
              {{ formatDate(u.last_login_at) }}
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
          <TableRow v-if="!pending && otherUsers.length === 0">
            <TableCell colspan="6" class="py-8 text-center text-muted-foreground">
              No approved or rejected users yet.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>
  </div>
</template>
