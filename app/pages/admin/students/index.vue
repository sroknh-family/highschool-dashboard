<script setup lang="ts">
import type { ClassDTO, StudentDTO } from '#shared/types/domain'
import type { StudentFormSubmitPayload } from '~/components/students/StudentFormDialog.vue'
import { sumClassesTuition } from '#shared/utils/tuition'
import { toast } from 'vue-sonner'
import { downloadStudentsXlsx } from '~/utils/exportExcel'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const router = useRouter()
const { t, displayCurrency } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatMoney, formatClassLabel } = useFormatters()

function studentFeeCurrency(student: StudentDTO) {
  return sumClassesTuition(student.classes, { exchangeRateKhr: exchangeRateKhr.value }).currency
}

const search = ref('')
const classFilter = ref<string>(typeof route.query.classId === 'string' && route.query.classId ? route.query.classId : 'all')
const rawStatus = typeof route.query.status === 'string' ? route.query.status : 'all'
const statusFilter = ref<'all' | 'active' | 'inactive'>(
  rawStatus === 'active' || rawStatus === 'inactive' ? rawStatus : 'all',
)
const statusOptions = computed(() => [
  { value: 'all', label: t('common.all') },
  { value: 'active', label: t('common.active') },
  { value: 'inactive', label: t('common.inactive') },
])

watch(() => [route.query.classId, route.query.status], ([cid, st]) => {
  classFilter.value = typeof cid === 'string' && cid ? cid : 'all'
  statusFilter.value = st === 'active' || st === 'inactive' ? st : 'all'
})

watch([classFilter, statusFilter], ([cid, st]) => {
  const nextQuery: Record<string, any> = { ...route.query }
  if (cid && cid !== 'all')
    nextQuery.classId = cid
  else
    delete nextQuery.classId
  if (st && st !== 'all')
    nextQuery.status = st
  else
    delete nextQuery.status
  router.replace({ query: nextQuery })
})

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

const totalRosterCount = computed(() => (students.value ?? []).length)
const activeRosterCount = computed(() => (students.value ?? []).filter(s => s.active).length)
const unassignedRosterCount = computed(() => (students.value ?? []).filter(s => s.active && s.classIds.length === 0).length)

const filteredStudents = computed(() => {
  const list = students.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((s) => {
    if (statusFilter.value === 'active' && !s.active)
      return false
    if (statusFilter.value === 'inactive' && s.active)
      return false
    if (classFilter.value === 'none' && s.classIds.length > 0)
      return false
    if (classFilter.value !== 'all' && classFilter.value !== 'none' && !s.classIds.includes(classFilter.value))
      return false
    if (!q)
      return true
    return s.full_name.toLowerCase().includes(q)
      || (s.student_code || '').toLowerCase().includes(q)
      || (s.contact || '').toLowerCase().includes(q)
      || (s.parent_phone || '').toLowerCase().includes(q)
      || (s.linkedUser?.username || '').toLowerCase().includes(q)
      || s.classes.some(c =>
        c.subject.toLowerCase().includes(q)
        || (c.grade || '').toLowerCase().includes(q)
        || (c.group_name || '').toLowerCase().includes(q),
      )
  })
})

function exportRosterExcel() {
  const rows = filteredStudents.value
  if (rows.length === 0)
    return
  downloadStudentsXlsx(rows, {
    displayCurrency: displayCurrency.value,
    exchangeRateKhr: exchangeRateKhr.value,
  })
  toast.success('Students Excel (.xlsx) downloaded')
}

function buildStudentBody(payload: StudentFormSubmitPayload) {
  return {
    student_code: payload.studentCode,
    full_name: payload.fullName,
    gender: payload.gender,
    contact: payload.contact,
    parent_phone: payload.parentPhone,
    address: payload.address,
    enrollment_date: payload.enrollmentDate,
    study_time: payload.studyTime,
    class_id: payload.classId,
    class_ids: payload.classIds,
    custom_fee_override: payload.customFeeOverride,
    discount_amount: payload.discountAmount,
    is_free_tuition: payload.isFreeTuition,
    notes: payload.notes,
  }
}

async function addStudent(payload: StudentFormSubmitPayload) {
  markLocalMutation()
  saving.value = true
  try {
    await $fetch('/api/students', {
      method: 'POST',
      body: buildStudentBody(payload),
    })
    showAddDialog.value = false
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'payments', 'classes'])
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

async function saveEdit(payload: StudentFormSubmitPayload) {
  if (!editingStudent.value)
    return
  markLocalMutation()
  saving.value = true
  try {
    await $fetch(`/api/students/${editingStudent.value.id}`, {
      method: 'PATCH',
      body: buildStudentBody(payload),
    })
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache(`student-${editingStudent.value.id}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'payments', 'classes'])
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
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    notifyLiveChange(['students', 'classes'])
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
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'approvals', 'payments', 'classes'])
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
      :title="t('students.title')"
      :description="t('students.description')"
    >
      <template #actions>
        <Button
          type="button"
          variant="outline"
          class="pressable"
          :disabled="filteredStudents.length === 0"
          @click="exportRosterExcel"
        >
          <Icon name="i-lucide-file-spreadsheet" class="mr-2 size-4" />
          {{ t('reports.exportExcel') }}
        </Button>
        <Button class="pressable" @click="showAddDialog = true">
          <Icon name="i-lucide-plus" class="mr-2 size-4" />
          {{ t('students.add') }}
        </Button>
      </template>
    </MotionPageHeader>

    <!-- Quiet summary strip -->
    <MotionReveal :delay="30" class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span>
        <strong class="font-medium text-foreground tabular-nums">{{ activeRosterCount }}</strong> {{ t('common.active').toLowerCase() }}
        / <span class="tabular-nums">{{ totalRosterCount }}</span> total
      </span>
      <button
        v-if="unassignedRosterCount > 0"
        type="button"
        class="motion-pill pressable text-amber-600 hover:underline tabular-nums"
        @click="statusFilter = 'active'; classFilter = classFilter === 'none' ? 'all' : 'none'"
      >
        {{ unassignedRosterCount }} {{ t('dashboard.unassignedStudents') }}
      </button>
    </MotionReveal>

    <MotionReveal :delay="60" class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          v-model="search"
          :placeholder="t('students.searchPlaceholder')"
          class="sm:w-72"
        />
        <Select v-if="(classes?.length ?? 0) > 0" v-model="classFilter">
          <SelectTrigger class="sm:w-48">
            <SelectValue :placeholder="t('common.allClasses')" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {{ t('common.allClasses') }}
            </SelectItem>
            <SelectItem v-for="cls in classes" :key="cls.id" :value="cls.id">
              {{ formatClassLabel(cls) }}
            </SelectItem>
            <SelectItem value="none">
              {{ t('common.noClass') }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
    </MotionReveal>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load students</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <MotionReveal :delay="100">
      <!-- Mobile cards -->
      <Transition name="fade-swap" mode="out-in">
        <MotionCardSkeleton v-if="pending && !students" key="students-mobile-loading" :count="3" class="md:hidden" />

        <TransitionGroup
          v-else
          key="students-mobile-list"
          name="list"
          tag="div"
          class="flex flex-col gap-3 md:hidden"
        >
          <Card v-for="student in filteredStudents" :key="student.id" class="motion-card">
            <CardContent class="space-y-3 p-4">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <NuxtLink :to="`/admin/students/${student.id}`" class="font-medium hover:underline">
                      {{ student.full_name }}
                    </NuxtLink>
                    <span v-if="student.student_code" class="font-mono text-[11px] text-muted-foreground">
                      {{ student.student_code }}
                    </span>
                  </div>
                  <p class="text-xs text-muted-foreground">
                    {{ student.contact || student.parent_phone || 'No contact' }}
                    <template v-if="student.linkedUser">
                      · {{ student.linkedUser.username ? `@${student.linkedUser.username}` : student.linkedUser.name || 'Linked' }}
                    </template>
                  </p>
                  <div class="mt-1 flex flex-wrap gap-1.5">
                    <Badge
                      v-for="cls in student.classes"
                      :key="cls.id"
                      variant="outline"
                      class="text-[11px] font-normal"
                    >
                      {{ formatClassLabel(cls) }}
                    </Badge>
                    <Badge variant="secondary" class="text-[11px] font-semibold tabular-nums">
                      {{ student.is_free_tuition ? t('status.waived') : formatMoney(student.effectiveMonthlyFee, studentFeeCurrency(student)) }}
                    </Badge>
                  </div>
                </div>
                <Badge :variant="student.active ? 'default' : 'secondary'" class="shrink-0">
                  {{ student.active ? t('common.active') : t('common.inactive') }}
                </Badge>
              </div>
              <div class="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" class="pressable flex-1" as-child>
                  <NuxtLink :to="`/admin/students/${student.id}`">
                    {{ t('common.view') }}
                  </NuxtLink>
                </Button>
                <Button variant="outline" size="sm" class="pressable flex-1" @click="openEdit(student)">
                  {{ t('common.edit') }}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger as-child>
                    <Button type="button" variant="ghost" size="icon" class="pressable size-8 shrink-0 text-muted-foreground" aria-label="More actions">
                      <Icon name="i-lucide-more-horizontal" class="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem @click="navigateTo(`/admin/payments?search=${encodeURIComponent(student.student_code || student.full_name)}`)">
                      <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
                      {{ t('classes.payments') }}
                    </DropdownMenuItem>
                    <DropdownMenuItem @click="toggleActive(student)">
                      <Icon :name="student.active ? 'i-lucide-user-x' : 'i-lucide-user-check'" class="mr-2 size-4" />
                      {{ student.active ? 'Deactivate' : 'Activate' }}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem class="text-destructive focus:text-destructive" @click="requestDeleteStudent(student)">
                      <Icon name="i-lucide-trash-2" class="mr-2 size-4" />
                      {{ t('common.delete') }}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </CardContent>
          </Card>

          <MotionEmptyState
            v-if="filteredStudents.length === 0"
            key="empty-students-mobile"
            illustration="empty-students"
            card
            :description="search || classFilter !== 'all' || statusFilter !== 'all' ? 'No students match your filter.' : 'No students yet. Click Add Student to create one.'"
          />
        </TransitionGroup>
      </Transition>

      <!-- Desktop table -->
      <Card class="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{{ t('students.fullName') }}</TableHead>
              <TableHead>{{ t('nav.classes') }}</TableHead>
              <TableHead>{{ t('students.effectiveFee') }}</TableHead>
              <TableHead>Contact &amp; Telegram</TableHead>
              <TableHead>{{ t('common.status') }}</TableHead>
              <TableHead class="text-right">
                {{ t('common.actions') }}
              </TableHead>
            </TableRow>
          </TableHeader>
          <Transition name="fade-swap" mode="out-in">
            <MotionTableSkeleton v-if="pending && !students" key="students-table-loading" :columns="6" :rows="4" />
            <TransitionGroup
              v-else
              key="students-table-body"
              tag="tbody"
              name="list"
              data-slot="table-body"
              class="[&_tr:last-child]:border-0"
            >
              <TableRow v-for="student in filteredStudents" :key="student.id" class="motion-row">
                <TableCell class="font-medium">
                  <NuxtLink :to="`/admin/students/${student.id}`" class="hover:underline">
                    {{ student.full_name }}
                  </NuxtLink>
                  <p v-if="student.student_code" class="font-mono text-[11px] text-muted-foreground">
                    {{ student.student_code }}
                  </p>
                </TableCell>
                <TableCell>
                  <div v-if="student.classes.length > 0" class="flex flex-wrap gap-1">
                    <Badge
                      v-for="cls in student.classes"
                      :key="cls.id"
                      variant="outline"
                      class="font-normal"
                    >
                      {{ formatClassLabel(cls) }}
                    </Badge>
                  </div>
                  <span v-else class="text-muted-foreground">—</span>
                </TableCell>
                <TableCell class="font-medium tabular-nums">
                  <Badge v-if="student.is_free_tuition" variant="outline">
                    {{ t('status.waived') }}
                  </Badge>
                  <span v-else>{{ formatMoney(student.effectiveMonthlyFee, studentFeeCurrency(student)) }}</span>
                </TableCell>
                <TableCell class="text-muted-foreground">
                  <p class="text-sm text-foreground/90">
                    {{ student.contact || student.parent_phone || '—' }}
                  </p>
                  <p v-if="student.linkedUser" class="text-[11px] text-muted-foreground">
                    {{ student.linkedUser.username ? `@${student.linkedUser.username}` : student.linkedUser.name || 'Linked' }}
                  </p>
                </TableCell>
                <TableCell>
                  <Badge :variant="student.active ? 'default' : 'secondary'">
                    {{ student.active ? t('common.active') : t('common.inactive') }}
                  </Badge>
                </TableCell>
                <TableCell class="text-right">
                  <div class="flex items-center justify-end gap-1.5">
                    <Button variant="outline" size="sm" class="pressable" as-child>
                      <NuxtLink :to="`/admin/students/${student.id}`">
                        {{ t('common.view') }}
                      </NuxtLink>
                    </Button>
                    <Button variant="outline" size="sm" class="pressable" @click="openEdit(student)">
                      {{ t('common.edit') }}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger as-child>
                        <Button type="button" variant="ghost" size="icon" class="pressable size-8 text-muted-foreground" aria-label="More actions">
                          <Icon name="i-lucide-more-horizontal" class="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem @click="navigateTo(`/admin/payments?search=${encodeURIComponent(student.student_code || student.full_name)}`)">
                          <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
                          {{ t('classes.payments') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem @click="toggleActive(student)">
                          <Icon :name="student.active ? 'i-lucide-user-x' : 'i-lucide-user-check'" class="mr-2 size-4" />
                          {{ student.active ? 'Deactivate' : 'Activate' }}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem class="text-destructive focus:text-destructive" @click="requestDeleteStudent(student)">
                          <Icon name="i-lucide-trash-2" class="mr-2 size-4" />
                          {{ t('common.delete') }}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
              <TableRow v-if="filteredStudents.length === 0" key="empty-students-desktop">
                <TableCell colspan="6">
                  <MotionEmptyState
                    illustration="empty-students"
                    :description="search || classFilter !== 'all' || statusFilter !== 'all' ? 'No students match your filter.' : 'No students yet. Click Add Student to create one.'"
                  />
                </TableCell>
              </TableRow>
            </TransitionGroup>
          </Transition>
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
            {{ t('common.cancel') }}
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deleting" @click="confirmDeleteStudent">
            {{ deleting ? 'Removing...' : 'Remove Student' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
