<script setup lang="ts">
import type { ClassDTO, ClassEnrollmentRequestDTO, StudentDTO } from '#shared/types/domain'
import { normalizeClassCurrency } from '#shared/utils/classUtils'
import { toast } from 'vue-sonner'

const props = withDefaults(defineProps<{
  classItem: ClassDTO | null
  students: StudentDTO[]
  pendingRequests?: ClassEnrollmentRequestDTO[]
}>(), {
  pendingRequests: () => [],
})

const emit = defineEmits<{
  close: []
  updated: []
  requestReviewed: []
}>()

const { t } = useLocale()
const { formatMoney, formatPrice, formatClassLabel, formatDate } = useFormatters()

const assignSearch = ref('')
const showAllAssignable = ref(false)
const rosterSearch = ref('')
const busyId = ref<string | null>(null)
const busyRequestId = ref<string | null>(null)
const confirmRemoveId = ref<string | null>(null)
const lastClassId = ref<string | null>(null)
const overrideDrafts = ref<Record<string, string>>({})
const savedOverrides = ref<Record<string, string>>({})

const classCurrency = computed(() => normalizeClassCurrency(props.classItem?.currency || 'USD'))
const overridePlaceholder = computed(() => (classCurrency.value === 'KHR' ? 'Custom ៛' : 'Custom $'))
const overrideStep = computed(() => (classCurrency.value === 'KHR' ? '100' : '0.01'))

const classPendingRequests = computed(() => {
  const cid = props.classItem?.id
  if (!cid)
    return []
  return props.pendingRequests.filter(r => r.status === 'pending' && r.class_id === cid)
})

const enrolledStudents = computed(() => {
  if (!props.classItem)
    return []
  const cid = props.classItem.id
  return props.students
    .filter(s => s.classIds.includes(cid))
    .sort((a, b) => {
      if (a.active !== b.active)
        return a.active ? -1 : 1
      return a.full_name.localeCompare(b.full_name)
    })
})

const activeEnrolledCount = computed(() => enrolledStudents.value.filter(s => s.active).length)
const inactiveEnrolledCount = computed(() => enrolledStudents.value.length - activeEnrolledCount.value)

const filteredEnrolledStudents = computed(() => {
  const q = rosterSearch.value.trim().toLowerCase()
  if (!q)
    return enrolledStudents.value
  return enrolledStudents.value.filter(s =>
    s.full_name.toLowerCase().includes(q)
    || (s.student_code || '').toLowerCase().includes(q)
    || (s.contact || '').toLowerCase().includes(q)
    || (s.linkedUser?.username || '').toLowerCase().includes(q),
  )
})

const assignableStudents = computed(() => {
  if (!props.classItem)
    return []
  const cid = props.classItem.id
  return props.students
    .filter(s => s.active && !s.classIds.includes(cid))
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
})

const filteredAssignableStudents = computed(() => {
  const q = assignSearch.value.trim().toLowerCase()
  if (!q)
    return assignableStudents.value
  return assignableStudents.value.filter(s =>
    s.full_name.toLowerCase().includes(q)
    || (s.student_code || '').toLowerCase().includes(q)
    || (s.contact || '').toLowerCase().includes(q)
    || (s.linkedUser?.username || '').toLowerCase().includes(q)
    || s.classes.some(c => formatClassLabel(c).toLowerCase().includes(q)),
  )
})

const showAssignableList = computed(() =>
  assignableStudents.value.length > 0 && (Boolean(assignSearch.value.trim()) || showAllAssignable.value),
)

function serverOverrideString(stu: StudentDTO): string {
  return stu.custom_fee_override !== null && stu.custom_fee_override !== undefined
    ? String(stu.custom_fee_override)
    : ''
}

watch([() => props.classItem?.id ?? null, () => props.students], ([cid, list]) => {
  if (!cid) {
    lastClassId.value = null
    overrideDrafts.value = {}
    savedOverrides.value = {}
    assignSearch.value = ''
    rosterSearch.value = ''
    confirmRemoveId.value = null
    showAllAssignable.value = false
    return
  }

  const classChanged = cid !== lastClassId.value
  if (classChanged) {
    lastClassId.value = cid
    assignSearch.value = ''
    rosterSearch.value = ''
    confirmRemoveId.value = null
    showAllAssignable.value = false
  }

  const nextDrafts: Record<string, string> = {}
  const nextSaved: Record<string, string> = {}
  for (const s of list) {
    if (!s.classIds.includes(cid))
      continue
    const serverVal = serverOverrideString(s)
    nextSaved[s.id] = serverVal
    if (classChanged || !(s.id in overrideDrafts.value) || overrideDrafts.value[s.id] === (savedOverrides.value[s.id] ?? '')) {
      nextDrafts[s.id] = serverVal
    }
    else {
      nextDrafts[s.id] = overrideDrafts.value[s.id] ?? serverVal
    }
  }
  overrideDrafts.value = nextDrafts
  savedOverrides.value = nextSaved
}, { immediate: true })

function isOverrideDirty(stu: StudentDTO): boolean {
  const draft = String(overrideDrafts.value[stu.id] ?? '').trim()
  const saved = serverOverrideString(stu).trim()
  return draft !== saved
}

async function reviewRequest(req: ClassEnrollmentRequestDTO, status: 'approved' | 'rejected') {
  markLocalMutation()
  busyRequestId.value = req.id
  try {
    await $fetch(`/api/class-requests/${req.id}`, {
      method: 'PATCH',
      body: { status },
    })
    const name = req.studentName || req.telegramName || 'Student'
    toast.success(status === 'approved' ? `Approved and enrolled ${name}` : `Rejected application from ${name}`)
    emit('requestReviewed')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to review request')
  }
  finally {
    busyRequestId.value = null
  }
}

async function assignStudent(stu: StudentDTO) {
  if (!props.classItem)
    return
  markLocalMutation()
  busyId.value = stu.id
  try {
    await $fetch(`/api/students/${stu.id}`, {
      method: 'PATCH',
      body: { add_class_id: props.classItem.id },
    })
    assignSearch.value = ''
    toast.success(`Added ${stu.full_name} to class`)
    emit('updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to add student')
  }
  finally {
    busyId.value = null
  }
}

async function confirmUnassignStudent(student: StudentDTO) {
  if (!props.classItem)
    return
  markLocalMutation()
  busyId.value = student.id
  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PATCH',
      body: { remove_class_id: props.classItem.id },
    })
    confirmRemoveId.value = null
    toast.success(`Removed ${student.full_name} from class`)
    emit('updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to remove student')
  }
  finally {
    busyId.value = null
  }
}

async function persistOverride(student: StudentDTO, parsed: number | null) {
  markLocalMutation()
  busyId.value = student.id
  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PATCH',
      body: { custom_fee_override: parsed },
    })
    const formatted = parsed === null ? '' : String(parsed)
    overrideDrafts.value[student.id] = formatted
    savedOverrides.value[student.id] = formatted
    toast.success(
      parsed === null
        ? 'Cleared custom fee override'
        : `Set custom fee override to ${formatPrice(parsed, classCurrency.value)}`,
    )
    emit('updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update custom fee')
  }
  finally {
    busyId.value = null
  }
}

async function saveCustomOverride(student: StudentDTO) {
  const raw = String(overrideDrafts.value[student.id] ?? '').trim()
  let parsed: number | null = null
  if (raw !== '') {
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0) {
      toast.error('Invalid custom fee amount')
      return
    }
    parsed = n
  }
  await persistOverride(student, parsed)
}

async function clearCustomOverride(student: StudentDTO) {
  await persistOverride(student, null)
}

function handleOpenChange(val: boolean) {
  if (!val && (busyId.value || busyRequestId.value))
    return
  if (!val)
    emit('close')
}
</script>

<template>
  <Dialog :open="Boolean(classItem)" @update:open="handleOpenChange">
    <DialogContent class="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {{ classItem ? formatClassLabel(classItem) : '' }} — {{ t('students.title') }}
        </DialogTitle>
        <DialogDescription>
          Default monthly fee: {{ classItem ? formatMoney(classItem.price, classItem.currency) : '' }}. Review applications, add students, or adjust individual tuition overrides.
        </DialogDescription>
      </DialogHeader>

      <div>
        <MotionSmoothCollapse :open="classPendingRequests.length > 0" :inert="classPendingRequests.length === 0">
          <div class="mb-4 space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
                <Icon name="i-lucide-user-check" class="size-4" />
                <span>Pending Applications ({{ classPendingRequests.length }})</span>
              </div>
              <NuxtLink to="/admin/approvals#class-requests" class="text-[11px] text-muted-foreground hover:text-foreground hover:underline">
                Open Approvals
              </NuxtLink>
            </div>

            <TransitionGroup name="list" tag="div" class="relative divide-y rounded-md border bg-background">
              <div
                v-for="req in classPendingRequests"
                :key="req.id"
                class="motion-row flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div class="min-w-0 space-y-0.5">
                  <div class="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                    <span class="truncate">{{ req.studentName || req.telegramName || 'Student' }}</span>
                    <span v-if="req.studentCode" class="font-mono text-xs font-normal text-muted-foreground">
                      {{ req.studentCode }}
                    </span>
                    <span v-if="req.telegramUsername" class="text-xs font-normal text-muted-foreground">
                      @{{ req.telegramUsername }}
                    </span>
                  </div>
                  <p class="text-[11px] text-muted-foreground">
                    Requested {{ formatDate(req.created_at) }}
                    <span v-if="req.note"> · "{{ req.note }}"</span>
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    class="pressable h-7 px-2.5 text-xs"
                    :disabled="Boolean(busyRequestId)"
                    @click="reviewRequest(req, 'approved')"
                  >
                    {{ busyRequestId === req.id ? 'Saving...' : 'Approve' }}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    class="pressable h-7 px-2.5 text-xs text-destructive hover:text-destructive"
                    :disabled="Boolean(busyRequestId)"
                    @click="reviewRequest(req, 'rejected')"
                  >
                    Reject
                  </Button>
                </div>
              </div>
            </TransitionGroup>
          </div>
        </MotionSmoothCollapse>

        <div class="space-y-4">
          <div class="rounded-lg border bg-muted/30 p-3">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div class="relative flex-1">
                <Icon name="i-lucide-search" class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  v-model="assignSearch"
                  placeholder="Search active student to add to this class..."
                  class="h-9 bg-background pl-8 pr-8 text-sm"
                  :disabled="assignableStudents.length === 0"
                />
                <button
                  v-if="assignSearch"
                  type="button"
                  class="pressable absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                  @click="assignSearch = ''"
                >
                  <Icon name="i-lucide-x" class="size-3.5" />
                </button>
              </div>
              <Button
                v-if="assignableStudents.length > 0 && !assignSearch.trim()"
                type="button"
                variant="outline"
                size="sm"
                class="motion-pill pressable h-9 shrink-0"
                @click="showAllAssignable = !showAllAssignable"
              >
                <Icon :name="showAllAssignable ? 'i-lucide-chevron-up' : 'i-lucide-user-plus'" class="mr-1.5 size-3.5" />
                {{ showAllAssignable ? 'Hide list' : `Browse (${assignableStudents.length})` }}
              </Button>
            </div>

            <MotionSmoothCollapse
              :open="assignableStudents.length === 0 || showAssignableList"
              :inert="!(assignableStudents.length === 0 || showAssignableList)"
            >
              <div class="pt-2">
                <Transition name="fade-swap" mode="out-in">
                  <p v-if="assignableStudents.length === 0" key="assign-all-enrolled" class="text-xs text-muted-foreground">
                    All active students are already enrolled in this class.
                  </p>

                  <div
                    v-else-if="showAssignableList"
                    key="assign-results"
                    class="max-h-44 overflow-y-auto rounded-md border bg-background"
                  >
                    <Transition name="fade-swap" mode="out-in">
                      <p v-if="filteredAssignableStudents.length === 0" key="assign-no-match" class="p-3 text-center text-xs text-muted-foreground">
                        No active students match "{{ assignSearch }}".
                      </p>
                      <TransitionGroup v-else key="assign-list" name="list" tag="div" class="relative divide-y">
                        <div
                          v-for="stu in filteredAssignableStudents"
                          :key="stu.id"
                          class="motion-row flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5 text-sm font-medium">
                              <span class="truncate">{{ stu.full_name }}</span>
                              <span v-if="stu.student_code" class="shrink-0 font-mono text-[11px] font-normal text-muted-foreground">
                                {{ stu.student_code }}
                              </span>
                            </div>
                            <p v-if="stu.classes.length > 0" class="truncate text-[11px] text-muted-foreground">
                              Also in {{ stu.classes.map(c => formatClassLabel(c)).join(', ') }}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            class="pressable h-7 shrink-0 px-2.5 text-xs"
                            :disabled="Boolean(busyId)"
                            @click="assignStudent(stu)"
                          >
                            <Icon name="i-lucide-plus" class="mr-1 size-3.5" />
                            {{ busyId === stu.id ? 'Adding...' : 'Add' }}
                          </Button>
                        </div>
                      </TransitionGroup>
                    </Transition>
                  </div>

                  <div v-else key="assign-idle" />
                </Transition>
              </div>
            </MotionSmoothCollapse>
          </div>

          <div class="space-y-2">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p class="text-xs font-medium text-muted-foreground tabular-nums">
                Enrolled ({{ activeEnrolledCount }} active<span v-if="inactiveEnrolledCount > 0">, {{ inactiveEnrolledCount }} inactive</span>)
              </p>
              <Input
                v-if="enrolledStudents.length > 5"
                v-model="rosterSearch"
                placeholder="Filter enrolled roster..."
                class="h-8 text-xs sm:w-52"
              />
            </div>

            <Transition name="fade-swap" mode="out-in">
              <div v-if="enrolledStudents.length === 0" key="enrolled-empty" class="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                No students enrolled in this class yet.
              </div>

              <div v-else-if="filteredEnrolledStudents.length === 0" key="enrolled-no-match" class="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">
                No enrolled students match "{{ rosterSearch }}".
              </div>

              <div v-else key="enrolled-list" class="rounded-lg border">
                <TransitionGroup name="list" tag="div" class="relative divide-y">
                  <div
                    v-for="stu in filteredEnrolledStudents"
                    :key="stu.id"
                    class="motion-row flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div class="min-w-0 space-y-0.5">
                      <div class="flex flex-wrap items-center gap-2">
                        <NuxtLink :to="`/admin/students/${stu.id}`" class="font-medium hover:underline">
                          {{ stu.full_name }}
                        </NuxtLink>
                        <span v-if="stu.student_code" class="font-mono text-xs text-muted-foreground">
                          {{ stu.student_code }}
                        </span>
                        <Badge v-if="!stu.active" variant="secondary" class="text-[10px]">
                          {{ t('common.inactive') }}
                        </Badge>
                      </div>
                      <p class="text-xs text-muted-foreground tabular-nums">
                        {{ t('students.effectiveFee') }}:
                        <strong class="text-foreground">{{ stu.is_free_tuition ? t('status.waived') : formatMoney(stu.effectiveMonthlyFee, classItem?.currency || 'USD') }}</strong>
                        <span v-if="stu.classes.length > 1" class="text-muted-foreground">
                          (total across {{ stu.classes.length }} classes)
                        </span>
                      </p>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                      <Input
                        v-model="overrideDrafts[stu.id]"
                        type="number"
                        min="0"
                        :step="overrideStep"
                        :placeholder="overridePlaceholder"
                        :disabled="stu.is_free_tuition || busyId === stu.id"
                        :title="stu.classes.length > 1 ? 'Overrides total monthly tuition across all enrolled classes' : 'Custom monthly fee override'"
                        class="h-8 w-28 text-xs tabular-nums"
                      />
                      <Button
                        v-if="isOverrideDirty(stu) && !stu.is_free_tuition"
                        type="button"
                        variant="outline"
                        size="sm"
                        class="pressable h-8 px-2.5 text-xs"
                        :disabled="busyId === stu.id"
                        @click="saveCustomOverride(stu)"
                      >
                        {{ busyId === stu.id ? '...' : t('common.save') }}
                      </Button>
                      <Button
                        v-else-if="stu.custom_fee_override !== null && stu.custom_fee_override !== undefined && !stu.is_free_tuition"
                        type="button"
                        variant="ghost"
                        size="icon"
                        class="pressable size-8 text-muted-foreground hover:text-foreground"
                        title="Clear custom fee override"
                        aria-label="Clear custom fee override"
                        :disabled="busyId === stu.id"
                        @click="clearCustomOverride(stu)"
                      >
                        <Icon name="i-lucide-rotate-ccw" class="size-3.5" />
                      </Button>

                      <Transition name="fade-swap" mode="out-in">
                        <div v-if="confirmRemoveId === stu.id" key="remove-confirm" class="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            class="pressable h-8 px-2.5 text-xs"
                            :disabled="busyId === stu.id"
                            @click="confirmUnassignStudent(stu)"
                          >
                            {{ busyId === stu.id ? 'Removing...' : 'Confirm' }}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            class="pressable h-8 px-2 text-xs"
                            :disabled="busyId === stu.id"
                            @click="confirmRemoveId = null"
                          >
                            {{ t('common.cancel') }}
                          </Button>
                        </div>
                        <Button
                          v-else
                          key="remove-trigger"
                          type="button"
                          variant="ghost"
                          size="sm"
                          class="pressable h-8 px-2 text-xs text-destructive hover:text-destructive"
                          :disabled="busyId === stu.id"
                          @click="confirmRemoveId = stu.id"
                        >
                          Remove
                        </Button>
                      </Transition>
                    </div>
                  </div>
                </TransitionGroup>
              </div>
            </Transition>
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" class="pressable" :disabled="Boolean(busyId || busyRequestId)" @click="emit('close')">
          {{ t('common.close') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
