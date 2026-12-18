<script setup lang="ts">
import type { ClassDTO, FinancialReportDTO, StudentDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'
import { downloadFinancialReportXlsx } from '~/utils/exportExcel'
import { downloadFinancialReportPdf } from '~/utils/exportPdf'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const { t, displayCurrency } = useLocale()
const { settings, exchangeRateKhr } = useSchoolSettings()
const { formatMoney, formatClassLabel, formatPaymentMethod } = useFormatters()

const todayIso = new Date().toISOString().slice(0, 10)
const currentYear = todayIso.slice(0, 4)

const fromDate = ref(`${currentYear}-01-01`)
const toDate = ref(todayIso)
const classFilter = ref<string>(typeof route.query.classId === 'string' && route.query.classId ? route.query.classId : 'all')
const studentFilter = ref<string>(typeof route.query.studentId === 'string' && route.query.studentId ? route.query.studentId : 'all')
const exportingPdf = ref(false)
const viewingReceiptId = ref<string | null>(null)

watch(() => [route.query.classId, route.query.studentId], ([cid, sid]) => {
  classFilter.value = typeof cid === 'string' && cid ? cid : 'all'
  studentFilter.value = typeof sid === 'string' && sid ? sid : 'all'
})

const { data: report, pending, error, refresh } = useInstantFetch<FinancialReportDTO>('/api/admin/reports', {
  key: computed(() => `admin-reports-${fromDate.value}-${toDate.value}-${classFilter.value}-${studentFilter.value}`),
  query: computed(() => ({
    from: fromDate.value || undefined,
    to: toDate.value || undefined,
    classId: classFilter.value === 'all' ? undefined : classFilter.value,
    studentId: studentFilter.value === 'all' ? undefined : studentFilter.value,
  })),
  watch: [fromDate, toDate, classFilter, studentFilter],
})

const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})
const { data: students, refresh: refreshStudents } = useInstantFetch<StudentDTO[]>('/api/students', {
  key: 'admin-students',
})

useLiveTopics(['payments', 'students', 'classes', 'settings'], () => {
  void refresh()
  void refreshClasses()
  void refreshStudents()
})

const monthChartData = computed(() => {
  const rate = exchangeRateKhr.value
  const isKhr = displayCurrency.value === 'KHR'
  return (report.value?.revenueByMonth ?? []).map(m => ({
    label: m.label,
    expected: isKhr ? Math.round((m.expected * rate) / 100) * 100 : m.expected,
    collected: isKhr ? Math.round((m.collected * rate) / 100) * 100 : m.collected,
  }))
})

const classChartData = computed(() => {
  const rate = exchangeRateKhr.value
  const isKhr = displayCurrency.value === 'KHR'
  return (report.value?.revenueByClass ?? []).map(c => ({
    className: c.className,
    collected: isKhr ? Math.round((c.collected * rate) / 100) * 100 : c.collected,
    outstanding: isKhr ? Math.round((c.outstanding * rate) / 100) * 100 : c.outstanding,
  }))
})

function chartYFormatter(val: number | Date) {
  const n = typeof val === 'number' ? val : 0
  if (displayCurrency.value === 'KHR')
    return `${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)} ៛`
  return `$${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)}`
}

function applyPreset(preset: 'thisMonth' | 'last3Months' | 'thisYear') {
  const now = new Date()
  if (preset === 'thisMonth') {
    fromDate.value = `${now.toISOString().slice(0, 7)}-01`
    toDate.value = now.toISOString().slice(0, 10)
  }
  else if (preset === 'last3Months') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1))
    fromDate.value = start.toISOString().slice(0, 10)
    toDate.value = now.toISOString().slice(0, 10)
  }
  else {
    fromDate.value = `${now.getUTCFullYear()}-01-01`
    toDate.value = now.toISOString().slice(0, 10)
  }
}

function handleExportExcel() {
  if (!report.value)
    return
  downloadFinancialReportXlsx(report.value, {
    schoolName: settings.value.school_name,
    displayCurrency: displayCurrency.value,
    exchangeRateKhr: exchangeRateKhr.value,
  })
  toast.success('Excel report downloaded')
}

async function handleExportPdf() {
  if (!report.value)
    return
  exportingPdf.value = true
  try {
    await downloadFinancialReportPdf(report.value, {
      schoolName: settings.value.school_name,
      displayCurrency: displayCurrency.value,
      exchangeRateKhr: exchangeRateKhr.value,
    })
    toast.success('PDF report downloaded')
  }
  catch {
    toast.error('Failed to generate PDF report')
  }
  finally {
    exportingPdf.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      :title="t('reports.title')"
      :description="t('reports.description')"
    >
      <template #actions>
        <Button
          type="button"
          variant="outline"
          class="pressable"
          :disabled="!report"
          @click="handleExportExcel"
        >
          <Icon name="i-lucide-file-spreadsheet" class="mr-2 size-4" />
          {{ t('reports.exportExcel') }}
        </Button>
        <Button
          type="button"
          class="pressable"
          :disabled="!report || exportingPdf"
          @click="handleExportPdf"
        >
          <Icon name="i-lucide-file-down" class="mr-2 size-4" />
          {{ t('reports.exportPdf') }}
        </Button>
      </template>
    </MotionPageHeader>

    <MotionReveal :delay="60">
      <Card class="motion-card p-4">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div class="space-y-1">
              <Label class="text-xs">From</Label>
              <Input v-model="fromDate" type="date" />
            </div>
            <div class="space-y-1">
              <Label class="text-xs">To</Label>
              <Input v-model="toDate" type="date" />
            </div>
            <div class="space-y-1">
              <Label class="text-xs">{{ t('nav.classes') }}</Label>
              <Select v-model="classFilter">
                <SelectTrigger>
                  <SelectValue :placeholder="t('common.allClasses')" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {{ t('common.allClasses') }}
                  </SelectItem>
                  <SelectItem v-for="cls in classes" :key="cls.id" :value="cls.id">
                    {{ formatClassLabel(cls) }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-1">
              <Label class="text-xs">{{ t('nav.students') }}</Label>
              <Select v-model="studentFilter">
                <SelectTrigger>
                  <SelectValue :placeholder="t('common.all')" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {{ t('common.all') }}
                  </SelectItem>
                  <SelectItem v-for="stu in students" :key="stu.id" :value="stu.id">
                    {{ stu.full_name }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div class="flex flex-wrap gap-1.5">
            <Button type="button" variant="outline" size="sm" class="pressable motion-pill" @click="applyPreset('thisMonth')">
              This Month
            </Button>
            <Button type="button" variant="outline" size="sm" class="pressable motion-pill" @click="applyPreset('last3Months')">
              Last 3 Months
            </Button>
            <Button type="button" variant="outline" size="sm" class="pressable motion-pill" @click="applyPreset('thisYear')">
              This Year
            </Button>
          </div>
        </div>
      </Card>
    </MotionReveal>

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <MotionReveal :delay="100">
      <Transition name="fade-swap" mode="out-in">
        <div v-if="pending && !report" key="loading" class="space-y-6">
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Skeleton v-for="i in 5" :key="i" class="h-28 w-full rounded-xl" />
          </div>
          <div class="grid gap-6 lg:grid-cols-2">
            <Skeleton class="h-[340px] w-full rounded-xl" />
            <Skeleton class="h-[340px] w-full rounded-xl" />
          </div>
          <Skeleton class="h-64 w-full rounded-xl" />
        </div>

        <div
          v-else-if="report"
          :key="`${fromDate}-${toDate}-${classFilter}-${studentFilter}`"
          class="space-y-6"
        >
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <MotionStatCard :title="t('reports.dailyRevenue')" icon="i-lucide-calendar-days" :delay="20">
              <template #value>
                <span class="tabular-nums">{{ formatMoney(report.dailyRevenue, 'USD') }}</span>
              </template>
            </MotionStatCard>

            <MotionStatCard :title="t('reports.monthlyRevenue')" icon="i-lucide-wallet" icon-class="text-primary" :delay="50">
              <template #value>
                <span class="tabular-nums">{{ formatMoney(report.monthlyRevenue, 'USD') }}</span>
              </template>
            </MotionStatCard>

            <MotionStatCard :title="t('reports.yearlyRevenue')" icon="i-lucide-trending-up" icon-class="text-emerald-600" :delay="80">
              <template #value>
                <span class="tabular-nums">{{ formatMoney(report.yearlyRevenue, 'USD') }}</span>
              </template>
            </MotionStatCard>

            <MotionStatCard :title="t('reports.unpaidTuition')" icon="i-lucide-alert-circle" icon-class="text-amber-500" :delay="110">
              <template #value>
                <span class="tabular-nums">{{ formatMoney(report.totalUnpaidTuition, 'USD') }}</span>
              </template>
            </MotionStatCard>

            <MotionStatCard :title="t('reports.outstandingBalance')" icon="i-lucide-coins" icon-class="text-destructive" :delay="140">
              <template #value>
                <span class="tabular-nums">{{ formatMoney(report.totalOutstandingBalance, 'USD') }}</span>
              </template>
              <template #subtitle>
                {{ report.unpaidInvoiceCount }} open invoice(s)
              </template>
            </MotionStatCard>
          </div>

          <MotionReveal :delay="160" class="grid gap-6 lg:grid-cols-2">
            <Card class="motion-card">
              <CardHeader>
                <CardTitle class="text-base">
                  {{ t('reports.byMonth') }}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ClientOnly>
                  <BarChart
                    v-if="monthChartData.length > 0"
                    :key="`rep-month-${displayCurrency}`"
                    class="h-[260px]"
                    :data="monthChartData"
                    index="label"
                    :categories="['expected', 'collected']"
                    :colors="['var(--chart-2)', 'var(--chart-1)']"
                    :y-formatter="chartYFormatter"
                    :rounded-corners="6"
                  />
                  <div v-else class="py-16 text-center text-sm text-muted-foreground">
                    No monthly revenue data in range.
                  </div>
                  <template #fallback>
                    <Skeleton class="h-[260px] w-full" />
                  </template>
                </ClientOnly>
              </CardContent>
            </Card>

            <Card class="motion-card">
              <CardHeader>
                <CardTitle class="text-base">
                  {{ t('reports.byClass') }}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ClientOnly>
                  <BarChart
                    v-if="classChartData.length > 0"
                    :key="`rep-class-${displayCurrency}`"
                    class="h-[260px]"
                    :data="classChartData"
                    index="className"
                    :categories="['collected', 'outstanding']"
                    :colors="['var(--chart-1)', 'var(--chart-4)']"
                    :y-formatter="chartYFormatter"
                    :rounded-corners="6"
                  />
                  <div v-else class="py-16 text-center text-sm text-muted-foreground">
                    No class revenue data in range.
                  </div>
                  <template #fallback>
                    <Skeleton class="h-[260px] w-full" />
                  </template>
                </ClientOnly>
              </CardContent>
            </Card>
          </MotionReveal>

          <MotionReveal :delay="200">
            <Card class="motion-card overflow-hidden">
              <CardHeader>
                <CardTitle class="text-base">
                  {{ t('reports.history') }} ({{ report.payments.length }})
                </CardTitle>
              </CardHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{{ t('students.fullName') }}</TableHead>
                    <TableHead>{{ t('nav.classes') }}</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead>Fee</TableHead>
                    <TableHead>Paid</TableHead>
                    <TableHead>{{ t('payments.remaining') }}</TableHead>
                    <TableHead>{{ t('payments.method') }}</TableHead>
                    <TableHead>{{ t('common.status') }}</TableHead>
                    <TableHead class="text-right">
                      {{ t('dashboard.viewReceipt') }}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <tbody>
                  <TableRow v-for="p in report.payments" :key="p.paymentId" class="motion-row">
                    <TableCell class="font-medium">
                      <NuxtLink :to="`/admin/students/${p.studentId}`" class="hover:underline">
                        {{ p.studentName }}
                      </NuxtLink>
                      <p v-if="p.studentCode" class="font-mono text-[11px] text-muted-foreground">
                        {{ p.studentCode }}
                      </p>
                    </TableCell>
                    <TableCell class="text-muted-foreground">
                      {{ p.className || '—' }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ p.period }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ formatMoney(p.amount, p.currency) }}
                    </TableCell>
                    <TableCell class="font-medium text-emerald-600 tabular-nums">
                      {{ formatMoney(p.paidAmount, p.currency) }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ formatMoney(p.remaining, p.currency) }}
                    </TableCell>
                    <TableCell class="text-xs text-muted-foreground">
                      <div>{{ formatPaymentMethod(p.paymentMethod) }}</div>
                      <p v-if="p.referenceNo" class="font-mono text-[11px] text-muted-foreground">
                        {{ p.referenceNo }}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge
                        :variant="p.status === 'paid' ? 'default' : p.status === 'waived' ? 'outline' : p.status === 'partial' ? 'secondary' : 'destructive'"
                        class="capitalize"
                      >
                        {{ t(`status.${p.status}` as any) }}
                      </Badge>
                    </TableCell>
                    <TableCell class="text-right">
                      <Button
                        v-if="p.receiptId"
                        type="button"
                        size="sm"
                        variant="outline"
                        class="pressable"
                        @click="viewingReceiptId = p.receiptId"
                      >
                        <Icon name="i-lucide-receipt" class="mr-1.5 size-3.5" />
                        {{ p.receiptNumber || t('dashboard.viewReceipt') }}
                      </Button>
                      <span v-else class="text-xs text-muted-foreground">—</span>
                    </TableCell>
                  </TableRow>
                  <TableRow v-if="report.payments.length === 0">
                    <TableCell colspan="9" class="py-10 text-center text-muted-foreground">
                      No payment records match the selected filters.
                    </TableCell>
                  </TableRow>
                </tbody>
              </Table>
            </Card>
          </MotionReveal>
        </div>
      </Transition>
    </MotionReveal>

    <PaymentsReceiptModal
      :receipt-id="viewingReceiptId"
      @close="viewingReceiptId = null"
    />
  </div>
</template>
