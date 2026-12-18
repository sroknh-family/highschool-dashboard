<script setup lang="ts">
import type { ClassDTO, PaymentItemDTO, ReceiptDTO, StudentDetailDTO } from '#shared/types/domain'
import type { StudentFormSubmitPayload } from '~/components/students/StudentFormDialog.vue'
import { resolvePaymentState } from '#shared/schemas/payments'
import { calculateEffectiveTuition, isPaymentOverdue, sumClassesTuition } from '#shared/utils/tuition'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const studentId = computed(() => String(route.params.id))
const { t } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatMoney, formatDate, formatClassLabel, formatPaymentMethod } = useFormatters()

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

const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)
const currentMonth = new Date().toISOString().slice(0, 7)
const recordingPayment = ref<PaymentItemDTO | null>(null)

function openRecordPayment() {
  if (!data.value)
    return
  const stu = data.value.student
  const existing = data.value.payments.find(p => p.period.slice(0, 7) === currentMonth)
  const summedClasses = sumClassesTuition(stu.classes, { exchangeRateKhr: exchangeRateKhr.value })
  const tuition = calculateEffectiveTuition({
    classPrice: summedClasses.total,
    customFeeOverride: stu.custom_fee_override,
    discountAmount: stu.discount_amount,
    isFreeTuition: stu.is_free_tuition,
  })
  const isStaleZeroRow = Boolean(
    existing
    && existing.status !== 'waived'
    && !stu.is_free_tuition
    && existing.amount === 0
    && existing.paid_amount === 0
    && tuition.netAmount > 0,
  )
  const effectiveExisting = isStaleZeroRow ? null : existing
  const amount = effectiveExisting ? effectiveExisting.amount : tuition.netAmount
  const paidAmount = effectiveExisting ? effectiveExisting.paid_amount : 0
  const todayIso = new Date().toISOString().slice(0, 10)
  const resolved = resolvePaymentState(
    amount,
    effectiveExisting ? paidAmount : undefined,
    effectiveExisting ? effectiveExisting.status : (tuition.waived ? 'waived' : 'unpaid'),
    existing?.due_date ? { dueDate: existing.due_date, today: todayIso } : undefined,
  )

  recordingPayment.value = {
    paymentId: existing?.id ?? null,
    studentId: stu.id,
    studentCode: stu.student_code,
    fullName: stu.full_name,
    contact: stu.contact,
    classId: stu.class_id,
    classIds: stu.classIds,
    classInfo: stu.classInfo,
    classes: stu.classes,
    hasLinkedUser: Boolean(stu.linkedUser),
    baseAmount: effectiveExisting ? effectiveExisting.base_amount : tuition.baseAmount,
    discountAmount: effectiveExisting ? effectiveExisting.discount_amount : tuition.discountAmount,
    adjustmentAmount: effectiveExisting ? effectiveExisting.adjustment_amount : 0,
    amount: resolved.amount,
    paidAmount: resolved.paidAmount,
    remaining: resolved.remaining,
    currency: existing?.currency || summedClasses.currency || stu.classInfo?.currency || 'USD',
    status: resolved.status,
    dueDate: existing?.due_date ?? null,
    isOverdue: isPaymentOverdue(resolved.status, existing?.due_date ?? null, todayIso),
    isFreeTuition: stu.is_free_tuition || resolved.status === 'waived',
    paymentMethod: existing?.payment_method || 'cash',
    referenceNo: existing?.reference_no ?? null,
    paidAt: existing?.paid_at ?? null,
    note: existing?.note ?? '',
    latestReceiptId: existing?.receiptId ?? null,
    latestReceiptNumber: existing?.receiptNumber ?? null,
  }
}

async function handlePaymentRecorded(receipt?: ReceiptDTO | null) {
  recordingPayment.value = null
  invalidateFetchCache(`student-${studentId.value}`)
  invalidateFetchCache('admin-students')
  invalidateFetchCache('payments-')
  invalidateFetchCache('admin-reports-')
  invalidateFetchCache('admin-summary')
  notifyLiveChange(['payments', 'students'])
  await refresh()
  if (receipt) {
    toast.success(`Receipt ${receipt.receipt_number} issued`, {
      action: {
        label: t('dashboard.viewReceipt'),
        onClick: () => {
          preloadedReceipt.value = receipt
          viewingReceiptId.value = receipt.id
        },
      },
    })
  }
}

function openEdit() {
  if (!data.value)
    return
  showEdit.value = true
}

function openReceipt(id: string | null) {
  if (!id)
    return
  preloadedReceipt.value = data.value?.receipts.find(r => r.id === id) ?? null
  viewingReceiptId.value = id
}

const addingClassId = ref('__none__')
const classBusyId = ref<string | null>(null)

const availableToAddClasses = computed(() => {
  const currentSet = new Set(data.value?.student.classIds ?? [])
  return (classes.value ?? []).filter(c => c.active && !currentSet.has(c.id))
})

async function addClassToStudent() {
  if (!data.value || addingClassId.value === '__none__')
    return
  markLocalMutation()
  classBusyId.value = addingClassId.value
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: { add_class_id: addingClassId.value },
    })
    addingClassId.value = '__none__'
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'classes', 'payments'])
    toast.success('Class added')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to add class')
  }
  finally {
    classBusyId.value = null
  }
}

async function removeClassFromStudent(classIdToRemove: string) {
  markLocalMutation()
  classBusyId.value = classIdToRemove
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: { remove_class_id: classIdToRemove },
    })
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'classes', 'payments'])
    toast.success('Removed from class')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to remove class')
  }
  finally {
    classBusyId.value = null
  }
}

async function saveEdit(payload: StudentFormSubmitPayload) {
  markLocalMutation()
  saving.value = true
  try {
    await $fetch(`/api/students/${studentId.value}`, {
      method: 'PATCH',
      body: {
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
      },
    })
    showEdit.value = false
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'payments', 'classes'])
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
  markLocalMutation()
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
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    notifyLiveChange(['students', 'classes'])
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
  markLocalMutation()
  const includeUser = Boolean(data.value?.student.linkedUser) && deleteAlsoUser.value
  deleting.value = true
  try {
    await $fetch(`/api/students/${studentId.value}${includeUser ? '?deleteUser=1' : ''}`, { method: 'DELETE' })
    showDeleteDialog.value = false
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('payments-')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'approvals', 'payments', 'classes'])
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

function paymentStatusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'paid')
    return 'default'
  if (status === 'waived')
    return 'outline'
  if (status === 'partial')
    return 'secondary'
  return 'destructive'
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Transition name="fade-swap" mode="out-in">
      <div v-if="pending && !data" key="student-detail-loading" class="space-y-4">
        <Skeleton class="h-10 w-64" />
        <Skeleton class="h-56 w-full" />
      </div>

      <div v-else-if="data" :key="`student-detail-${data.student.id}`" class="flex flex-col gap-6">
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
              <Badge v-if="data.student.student_code" variant="secondary" class="font-mono text-xs">
                {{ data.student.student_code }}
              </Badge>
              <Badge :variant="data.student.active ? 'default' : 'secondary'">
                {{ data.student.active ? t('common.active') : t('common.inactive') }}
              </Badge>
              <Badge
                v-for="cls in data.student.classes"
                :key="cls.id"
                variant="outline"
              >
                {{ formatClassLabel(cls) }}
              </Badge>
            </div>
          </template>
          <template #description>
            {{ data.student.contact || data.student.parent_phone || 'No contact on file' }}
            <template v-if="data.student.linkedUser">
              · Telegram: {{ data.student.linkedUser.username ? `@${data.student.linkedUser.username}` : data.student.linkedUser.name }}
            </template>
          </template>
          <template #actions>
            <Button size="sm" class="pressable" @click="openRecordPayment">
              <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
              {{ t('students.recordPayment') }}
            </Button>
            <Button variant="outline" size="sm" class="pressable" @click="openEdit">
              {{ t('common.edit') }}
            </Button>
            <Button variant="outline" size="sm" class="pressable" @click="toggleActive">
              {{ data.student.active ? 'Deactivate' : 'Activate' }}
            </Button>
            <Button variant="destructive" size="sm" class="pressable" @click="requestDelete">
              {{ t('common.delete') }}
            </Button>
          </template>
        </MotionPageHeader>

        <!-- Profile & Effective Tuition Breakdown -->
        <div class="grid gap-4 lg:grid-cols-2">
          <MotionReveal :delay="30">
            <Card class="motion-card h-full">
              <CardHeader>
                <CardTitle class="text-base">
                  Student Profile
                </CardTitle>
              </CardHeader>
              <CardContent class="grid grid-cols-2 gap-y-2.5 text-sm">
                <span class="text-muted-foreground">{{ t('students.code') }}</span>
                <span class="text-right font-mono">{{ data.student.student_code || '—' }}</span>

                <span class="text-muted-foreground">{{ t('students.gender') }}</span>
                <span class="text-right capitalize">{{ data.student.gender || '—' }}</span>

                <span class="text-muted-foreground">{{ t('students.contact') }}</span>
                <span class="text-right">{{ data.student.contact || '—' }}</span>

                <span class="text-muted-foreground">{{ t('students.parentPhone') }}</span>
                <span class="text-right">{{ data.student.parent_phone || '—' }}</span>

                <span class="text-muted-foreground">{{ t('students.enrollmentDate') }}</span>
                <span class="text-right">{{ formatDate(data.student.enrollment_date) }}</span>

                <span class="text-muted-foreground">{{ t('students.studyTime') }}</span>
                <span class="text-right">{{ data.student.study_time || data.student.classInfo?.schedule_time || '—' }}</span>

                <span class="text-muted-foreground">{{ t('students.address') }}</span>
                <span class="text-right">{{ data.student.address || '—' }}</span>

                <template v-if="data.student.notes">
                  <span class="text-muted-foreground">{{ t('students.notes') }}</span>
                  <span class="text-right">{{ data.student.notes }}</span>
                </template>
              </CardContent>
            </Card>
          </MotionReveal>

          <MotionReveal :delay="70">
            <Card class="motion-card h-full">
              <CardHeader>
                <CardTitle class="text-base">
                  {{ t('students.effectiveFee') }}
                </CardTitle>
              </CardHeader>
              <CardContent class="space-y-3 text-sm">
                <div class="grid grid-cols-2 gap-y-2">
                  <span class="text-muted-foreground">
                    {{ data.student.classes.length > 1 ? `Classes (${data.student.classes.length})` : 'Class Monthly Price' }}
                  </span>
                  <span class="text-right tabular-nums">
                    {{ formatMoney(sumClassesTuition(data.student.classes, { exchangeRateKhr }).total, sumClassesTuition(data.student.classes, { exchangeRateKhr }).currency) }}
                  </span>

                  <span class="text-muted-foreground">{{ t('students.customFee') }}</span>
                  <span class="text-right tabular-nums">
                    {{ data.student.custom_fee_override !== null ? formatMoney(data.student.custom_fee_override, sumClassesTuition(data.student.classes, { exchangeRateKhr }).currency) : '—' }}
                  </span>

                  <span class="text-muted-foreground">{{ t('students.discount') }}</span>
                  <span class="text-right tabular-nums">
                    -{{ formatMoney(data.student.discount_amount, sumClassesTuition(data.student.classes, { exchangeRateKhr }).currency) }}
                  </span>

                  <span class="text-muted-foreground">{{ t('students.freeTuition') }}</span>
                  <span class="text-right">
                    <Badge :variant="data.student.is_free_tuition ? 'default' : 'outline'">
                      {{ data.student.is_free_tuition ? 'Yes' : 'No' }}
                    </Badge>
                  </span>
                </div>

                <div class="flex items-center justify-between rounded-lg border bg-primary/5 px-4 py-3">
                  <span class="font-medium">{{ t('students.effectiveFee') }}</span>
                  <span class="text-lg font-bold text-primary tabular-nums">
                    {{ data.student.is_free_tuition ? t('status.waived') : formatMoney(data.student.effectiveMonthlyFee, sumClassesTuition(data.student.classes, { exchangeRateKhr }).currency) }}
                  </span>
                </div>
              </CardContent>
            </Card>
          </MotionReveal>
        </div>

        <!-- Enrolled Classes Management -->
        <MotionReveal :delay="110">
          <Card class="motion-card">
            <CardHeader class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle class="text-base">
                  {{ t('nav.classes') }} ({{ data.student.classes.length }})
                </CardTitle>
                <CardDescription>
                  A student can attend multiple classes; monthly tuition combines all enrolled classes unless overridden.
                </CardDescription>
              </div>
              <div v-if="availableToAddClasses.length > 0" class="flex items-center gap-2">
                <Select v-model="addingClassId">
                  <SelectTrigger class="w-56">
                    <SelectValue placeholder="Add class..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      Select a class...
                    </SelectItem>
                    <SelectItem v-for="cls in availableToAddClasses" :key="cls.id" :value="cls.id">
                      {{ formatClassLabel(cls) }} · {{ formatMoney(cls.price, cls.currency) }}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  class="pressable"
                  :disabled="addingClassId === '__none__' || Boolean(classBusyId)"
                  @click="addClassToStudent"
                >
                  Add
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <p v-if="data.student.classes.length === 0" class="text-sm text-muted-foreground">
                Not enrolled in any classes yet.
              </p>
              <TransitionGroup
                v-else
                name="list"
                tag="div"
                class="divide-y"
              >
                <div
                  v-for="cls in data.student.classes"
                  :key="cls.id"
                  class="motion-row -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-2.5 text-sm first:pt-2 last:pb-2"
                >
                  <div class="min-w-0">
                    <NuxtLink :to="`/admin/payments?classId=${cls.id}`" class="font-medium hover:underline">
                      {{ formatClassLabel(cls) }}
                    </NuxtLink>
                    <p class="text-xs text-muted-foreground">
                      {{ cls.teacher_name }} · {{ cls.schedule_time }}
                    </p>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="font-medium tabular-nums">
                      {{ formatMoney(cls.price, cls.currency) }}/mo
                    </span>
                    <Button variant="ghost" size="sm" class="pressable h-7 px-2 text-xs text-muted-foreground" as-child>
                      <NuxtLink :to="cls.grade ? `/admin/documents?grade=${encodeURIComponent(cls.grade)}` : `/admin/documents?classId=${cls.id}`">
                        Docs
                      </NuxtLink>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      class="pressable h-7 px-2 text-xs text-destructive"
                      :disabled="classBusyId === cls.id"
                      @click="removeClassFromStudent(cls.id)"
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              </TransitionGroup>
            </CardContent>
          </Card>
        </MotionReveal>

        <!-- Payment History -->
        <MotionReveal :delay="150">
          <Card class="motion-card overflow-hidden">
            <CardHeader class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>{{ t('students.paymentHistory') }}</CardTitle>
                <CardDescription>Monthly tuition records with instant receipt printing</CardDescription>
              </div>
              <div class="flex flex-wrap gap-2">
                <Button size="sm" class="pressable w-fit" @click="openRecordPayment">
                  <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
                  {{ t('students.recordPayment') }}
                </Button>
                <Button variant="outline" size="sm" class="pressable w-fit" as-child>
                  <NuxtLink :to="`/admin/payments?search=${encodeURIComponent(data.student.student_code || data.student.full_name)}`">
                    {{ t('dashboard.managePayments') }}
                  </NuxtLink>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead>Fee</TableHead>
                    <TableHead>Paid</TableHead>
                    <TableHead>{{ t('payments.remaining') }}</TableHead>
                    <TableHead>{{ t('payments.method') }}</TableHead>
                    <TableHead>{{ t('common.status') }}</TableHead>
                    <TableHead>{{ t('common.note') }}</TableHead>
                    <TableHead class="text-right">
                      {{ t('dashboard.viewReceipt') }}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow v-for="p in data.payments" :key="p.id" class="motion-row">
                    <TableCell class="font-medium">
                      {{ p.period.slice(0, 7) }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ formatMoney(p.amount, p.currency) }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ formatMoney(p.paid_amount, p.currency) }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ formatMoney(Math.max(0, Number((p.amount - p.paid_amount).toFixed(2))), p.currency) }}
                    </TableCell>
                    <TableCell>
                      <div>{{ formatPaymentMethod(p.payment_method) }}</div>
                      <p v-if="p.payer_masked" class="font-mono text-[11px] text-primary">
                        {{ p.payer_masked }}
                      </p>
                      <p v-if="p.reference_no" class="font-mono text-[11px] text-muted-foreground">
                        {{ p.reference_no }}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge :variant="paymentStatusVariant(p.status)" class="capitalize">
                        {{ t(`status.${p.status}` as any) }}
                      </Badge>
                    </TableCell>
                    <TableCell class="text-muted-foreground">
                      {{ p.note || '—' }}
                    </TableCell>
                    <TableCell class="text-right">
                      <Button
                        v-if="p.receiptId"
                        type="button"
                        size="sm"
                        variant="outline"
                        class="pressable"
                        @click="openReceipt(p.receiptId)"
                      >
                        <Icon name="i-lucide-receipt" class="mr-1.5 size-3.5" />
                        {{ p.receiptNumber || t('dashboard.viewReceipt') }}
                      </Button>
                      <span v-else class="text-xs text-muted-foreground">—</span>
                    </TableCell>
                  </TableRow>
                  <TableRow v-if="data.payments.length === 0" key="empty-payment-history">
                    <TableCell colspan="8" class="py-6 text-center text-muted-foreground">
                      No payment records yet.
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <!-- PayWay Card & KHQR Transaction Attempts -->
          <Card v-if="data.paywayTransactions && data.paywayTransactions.length > 0" class="motion-card">
            <CardHeader>
              <CardTitle class="text-base">
                {{ t('portal.paywayHistory') }}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>{{ t('payments.method') }}</TableHead>
                    <TableHead>{{ t('common.status') }}</TableHead>
                    <TableHead>{{ t('portal.cardLast4') }}</TableHead>
                    <TableHead>Tran ID</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow v-for="tx in data.paywayTransactions" :key="tx.id" class="motion-row">
                    <TableCell class="text-xs text-muted-foreground tabular-nums">
                      {{ (tx.paid_at || tx.created_at).slice(0, 16).replace('T', ' ') }}
                    </TableCell>
                    <TableCell class="font-medium tabular-nums">
                      {{ tx.billing_month || '—' }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ formatMoney(tx.amount, tx.currency) }}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" class="uppercase">
                        {{ tx.method }}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        :variant="tx.status === 'approved' ? 'default' : tx.status === 'pending' ? 'secondary' : 'destructive'"
                        class="capitalize"
                      >
                        {{ tx.status === 'approved' ? t('status.paid') : tx.status }}
                      </Badge>
                    </TableCell>
                    <TableCell class="font-mono text-xs">
                      {{ tx.payer_masked || '—' }}
                    </TableCell>
                    <TableCell class="font-mono text-xs text-muted-foreground">
                      {{ tx.tran_id }}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </MotionReveal>
      </div>
    </Transition>

    <StudentsStudentFormDialog
      v-model:open="showEdit"
      :student="data?.student"
      :classes="classes ?? []"
      :saving="saving"
      @submit="saveEdit"
    />

    <PaymentsPaymentDialog
      :item="recordingPayment"
      :month="currentMonth"
      @close="recordingPayment = null"
      @saved="handlePaymentRecorded"
    />

    <PaymentsReceiptModal
      :receipt-id="viewingReceiptId"
      :initial-receipt="preloadedReceipt"
      @close="viewingReceiptId = null; preloadedReceipt = null"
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
