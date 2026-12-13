<script setup lang="ts">
import type {
  AttendanceDayDTO,
  AttendanceReportDTO,
  AttendanceStatus,
  ClassDTO,
} from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t } = useLocale()
const { formatClassLabel } = useFormatters()

const activeTab = ref<'daily' | 'calendar' | 'report'>('daily')
const selectedDate = ref(new Date().toISOString().slice(0, 10))
const selectedMonth = ref(new Date().toISOString().slice(0, 7))
const classFilter = ref<string>('all')

const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

const { data: dayData, pending: loadingDay, error: dayError, refresh: refreshDay } = useInstantFetch<AttendanceDayDTO>('/api/attendance', {
  key: computed(() => `attendance-day-${selectedDate.value}-${classFilter.value}`),
  query: computed(() => ({
    date: selectedDate.value,
    classId: classFilter.value === 'all' ? undefined : classFilter.value,
  })),
  watch: [selectedDate, classFilter],
})

const { data: reportData, pending: loadingReport, error: reportError, refresh: refreshReport } = useInstantFetch<AttendanceReportDTO>('/api/attendance/report', {
  key: computed(() => `attendance-report-${selectedMonth.value}-${classFilter.value}`),
  query: computed(() => ({
    month: selectedMonth.value,
    classId: classFilter.value === 'all' ? undefined : classFilter.value,
  })),
  watch: [selectedMonth, classFilter],
})

useLiveTopics(['attendance', 'students', 'classes'], () => {
  void refreshDay()
  void refreshReport()
  void refreshClasses()
})

const draftStatuses = ref<Record<string, AttendanceStatus | null>>({})
const draftNotes = ref<Record<string, string>>({})
const saving = ref(false)

watch(dayData, (val) => {
  if (!val)
    return
  const nextStatuses: Record<string, AttendanceStatus | null> = {}
  const nextNotes: Record<string, string> = {}
  for (const entry of val.entries) {
    nextStatuses[entry.studentId] = entry.status
    nextNotes[entry.studentId] = entry.note || ''
  }
  draftStatuses.value = nextStatuses
  draftNotes.value = nextNotes
}, { immediate: true })

const liveCounts = computed(() => {
  const entries = dayData.value?.entries ?? []
  let present = 0
  let late = 0
  let absent = 0
  let unmarked = 0
  for (const e of entries) {
    const s = draftStatuses.value[e.studentId] ?? e.status
    if (s === 'present')
      present++
    else if (s === 'late')
      late++
    else if (s === 'absent')
      absent++
    else
      unmarked++
  }
  return { present, late, absent, unmarked, total: entries.length }
})

function setStatus(studentId: string, status: AttendanceStatus) {
  draftStatuses.value = {
    ...draftStatuses.value,
    [studentId]: status,
  }
}

function markAllPresent() {
  const entries = dayData.value?.entries ?? []
  const next: Record<string, AttendanceStatus | null> = { ...draftStatuses.value }
  for (const e of entries) {
    next[e.studentId] = 'present'
  }
  draftStatuses.value = next
}

async function saveDailyAttendance() {
  const entries = dayData.value?.entries ?? []
  const records = entries
    .map(e => ({
      studentId: e.studentId,
      status: draftStatuses.value[e.studentId],
      note: (draftNotes.value[e.studentId] || '').trim() || null,
    }))
    .filter((r): r is { studentId: string, status: AttendanceStatus, note: string | null } => Boolean(r.status))

  if (records.length === 0) {
    toast.error('Mark at least one student before saving')
    return
  }

  markLocalMutation()
  saving.value = true
  try {
    await $fetch('/api/attendance', {
      method: 'POST',
      body: {
        date: selectedDate.value,
        classId: classFilter.value === 'all' ? null : classFilter.value,
        records,
      },
    })
    invalidateFetchCache('attendance-')
    invalidateFetchCache('student-')
    notifyLiveChange(['attendance'])
    toast.success(`Saved attendance for ${selectedDate.value}`)
    await Promise.all([refreshDay(), refreshReport()])
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save attendance')
  }
  finally {
    saving.value = false
  }
}

// Monthly Calendar Grid computation
const calendarCells = computed(() => {
  const [yearStr, monthStr] = selectedMonth.value.split('-')
  const year = Number(yearStr)
  const mon = Number(monthStr)
  if (!year || !mon)
    return []

  const firstDay = new Date(Date.UTC(year, mon - 1, 1))
  const startWeekday = firstDay.getUTCDay() // 0 = Sun
  const totalDays = new Date(Date.UTC(year, mon, 0)).getUTCDate()

  const dayLookup = new Map((reportData.value?.calendarDays ?? []).map(d => [d.date, d]))
  const cells: Array<{
    key: string
    dayNum: number | null
    date: string | null
    stats: { present: number, late: number, absent: number, total: number } | null
  }> = []

  for (let i = 0; i < startWeekday; i++) {
    cells.push({ key: `pad-${i}`, dayNum: null, date: null, stats: null })
  }

  for (let d = 1; d <= totalDays; d++) {
    const dateStr = `${selectedMonth.value}-${String(d).padStart(2, '0')}`
    const stats = dayLookup.get(dateStr) ?? null
    cells.push({
      key: dateStr,
      dayNum: d,
      date: dateStr,
      stats: stats ? { present: stats.present, late: stats.late, absent: stats.absent, total: stats.total } : null,
    })
  }

  return cells
})

function openCalendarDay(dateStr: string | null) {
  if (!dateStr)
    return
  selectedDate.value = dateStr
  activeTab.value = 'daily'
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      :title="t('attendance.title')"
      :description="t('attendance.description')"
    >
      <template #actions>
        <Select v-model="classFilter">
          <SelectTrigger class="w-48">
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
      </template>
    </MotionPageHeader>

    <Tabs v-model="activeTab" class="space-y-4">
      <TabsList>
        <TabsTrigger value="daily">
          {{ t('attendance.dailyTab') }}
        </TabsTrigger>
        <TabsTrigger value="calendar">
          {{ t('attendance.calendarTab') }}
        </TabsTrigger>
        <TabsTrigger value="report">
          {{ t('attendance.reportTab') }}
        </TabsTrigger>
      </TabsList>

      <!-- Tab 1: Daily Tracker -->
      <TabsContent value="daily" class="space-y-4">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-wrap items-center gap-2">
            <Input v-model="selectedDate" type="date" class="w-44" />
            <Badge variant="default" class="tabular-nums">
              {{ t('status.present') }}: {{ liveCounts.present }}
            </Badge>
            <Badge variant="secondary" class="tabular-nums">
              {{ t('status.late') }}: {{ liveCounts.late }}
            </Badge>
            <Badge variant="destructive" class="tabular-nums">
              {{ t('status.absent') }}: {{ liveCounts.absent }}
            </Badge>
            <Badge variant="outline" class="tabular-nums">
              {{ t('status.unmarked') }}: {{ liveCounts.unmarked }}
            </Badge>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              class="pressable"
              :disabled="!dayData || dayData.entries.length === 0"
              @click="markAllPresent"
            >
              <Icon name="i-lucide-check-check" class="mr-1.5 size-4" />
              {{ t('attendance.markAllPresent') }}
            </Button>
            <Button
              type="button"
              size="sm"
              class="pressable"
              :disabled="saving || !dayData || dayData.entries.length === 0"
              @click="saveDailyAttendance"
            >
              <Icon name="i-lucide-save" class="mr-1.5 size-4" />
              {{ saving ? t('common.saving') : t('attendance.saveAttendance') }}
            </Button>
          </div>
        </div>

        <Alert v-if="dayError" variant="destructive">
          <AlertDescription>{{ dayError.message }}</AlertDescription>
        </Alert>

        <Card v-if="loadingDay && !dayData">
          <CardContent class="space-y-3 p-6">
            <Skeleton class="h-10 w-full" />
            <Skeleton class="h-10 w-full" />
            <Skeleton class="h-10 w-full" />
          </CardContent>
        </Card>

        <Card v-else class="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{{ t('students.fullName') }}</TableHead>
                <TableHead>{{ t('nav.classes') }}</TableHead>
                <TableHead>{{ t('common.status') }}</TableHead>
                <TableHead>{{ t('common.note') }}</TableHead>
              </TableRow>
            </TableHeader>
            <tbody>
              <TableRow v-for="entry in (dayData?.entries ?? [])" :key="entry.studentId">
                <TableCell class="font-medium">
                  <NuxtLink :to="`/admin/students/${entry.studentId}`" class="hover:underline">
                    {{ entry.fullName }}
                  </NuxtLink>
                  <p v-if="entry.studentCode" class="font-mono text-[11px] text-muted-foreground">
                    {{ entry.studentCode }}
                  </p>
                </TableCell>
                <TableCell>
                  <Badge v-if="entry.classInfo" variant="outline" class="font-normal">
                    {{ formatClassLabel(entry.classInfo) }}
                  </Badge>
                  <span v-else class="text-muted-foreground">—</span>
                </TableCell>
                <TableCell>
                  <div class="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      :variant="draftStatuses[entry.studentId] === 'present' ? 'default' : 'outline'"
                      class="pressable h-8 px-2.5 text-xs"
                      @click="setStatus(entry.studentId, 'present')"
                    >
                      {{ t('status.present') }}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      :variant="draftStatuses[entry.studentId] === 'late' ? 'secondary' : 'outline'"
                      class="pressable h-8 px-2.5 text-xs"
                      @click="setStatus(entry.studentId, 'late')"
                    >
                      {{ t('status.late') }}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      :variant="draftStatuses[entry.studentId] === 'absent' ? 'destructive' : 'outline'"
                      class="pressable h-8 px-2.5 text-xs"
                      @click="setStatus(entry.studentId, 'absent')"
                    >
                      {{ t('status.absent') }}
                    </Button>
                  </div>
                </TableCell>
                <TableCell>
                  <Input
                    v-model="draftNotes[entry.studentId]"
                    placeholder="Optional note..."
                    class="h-8 min-w-40 text-xs"
                  />
                </TableCell>
              </TableRow>
              <TableRow v-if="(dayData?.entries.length ?? 0) === 0">
                <TableCell colspan="4" class="py-10 text-center text-muted-foreground">
                  No active students found for this filter.
                </TableCell>
              </TableRow>
            </tbody>
          </Table>
        </Card>
      </TabsContent>

      <!-- Tab 2: Attendance Calendar -->
      <TabsContent value="calendar" class="space-y-4">
        <div class="flex items-center justify-between">
          <Input v-model="selectedMonth" type="month" class="w-44" />
          <p class="text-xs text-muted-foreground">
            Click any day to mark or edit attendance
          </p>
        </div>

        <Alert v-if="reportError" variant="destructive">
          <AlertDescription>{{ reportError.message }}</AlertDescription>
        </Alert>

        <Card class="p-4">
          <div class="mb-2 grid grid-cols-7 gap-2 text-center text-xs font-semibold text-muted-foreground">
            <span>Sun</span>
            <span>Mon</span>
            <span>Tue</span>
            <span>Wed</span>
            <span>Thu</span>
            <span>Fri</span>
            <span>Sat</span>
          </div>
          <div class="grid grid-cols-7 gap-2">
            <button
              v-for="cell in calendarCells"
              :key="cell.key"
              type="button"
              :disabled="!cell.date"
              class="min-h-20 rounded-lg border p-2 text-left transition-colors"
              :class="cell.date
                ? 'hover:border-primary hover:bg-primary/5 cursor-pointer'
                : 'border-transparent bg-transparent cursor-default'"
              @click="openCalendarDay(cell.date)"
            >
              <template v-if="cell.dayNum">
                <p class="text-xs font-semibold tabular-nums">
                  {{ cell.dayNum }}
                </p>
                <div v-if="cell.stats" class="mt-1.5 flex flex-wrap gap-1 text-[10px] tabular-nums">
                  <span class="rounded bg-emerald-500/15 px-1 text-emerald-700 dark:text-emerald-300">
                    P:{{ cell.stats.present }}
                  </span>
                  <span v-if="cell.stats.late > 0" class="rounded bg-amber-500/15 px-1 text-amber-700 dark:text-amber-300">
                    L:{{ cell.stats.late }}
                  </span>
                  <span v-if="cell.stats.absent > 0" class="rounded bg-destructive/15 px-1 text-destructive">
                    A:{{ cell.stats.absent }}
                  </span>
                </div>
              </template>
            </button>
          </div>
        </Card>
      </TabsContent>

      <!-- Tab 3: Monthly Report -->
      <TabsContent value="report" class="space-y-4">
        <div class="flex items-center justify-between">
          <Input v-model="selectedMonth" type="month" class="w-44" />
        </div>

        <Card v-if="loadingReport && !reportData" class="p-6">
          <Skeleton class="h-44 w-full" />
        </Card>

        <Card v-else class="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{{ t('students.fullName') }}</TableHead>
                <TableHead>{{ t('nav.classes') }}</TableHead>
                <TableHead>{{ t('status.present') }}</TableHead>
                <TableHead>{{ t('status.late') }}</TableHead>
                <TableHead>{{ t('status.absent') }}</TableHead>
                <TableHead>{{ t('attendance.totalDays') }}</TableHead>
                <TableHead class="w-44">
                  {{ t('attendance.rate') }}
                </TableHead>
              </TableRow>
            </TableHeader>
            <tbody>
              <TableRow v-for="stu in (reportData?.students ?? [])" :key="stu.studentId">
                <TableCell class="font-medium">
                  <NuxtLink :to="`/admin/students/${stu.studentId}`" class="hover:underline">
                    {{ stu.fullName }}
                  </NuxtLink>
                </TableCell>
                <TableCell>
                  <Badge v-if="stu.classInfo" variant="outline" class="font-normal">
                    {{ formatClassLabel(stu.classInfo) }}
                  </Badge>
                  <span v-else class="text-muted-foreground">—</span>
                </TableCell>
                <TableCell class="font-medium text-emerald-600 tabular-nums">
                  {{ stu.present }}
                </TableCell>
                <TableCell class="text-amber-600 tabular-nums">
                  {{ stu.late }}
                </TableCell>
                <TableCell class="text-destructive tabular-nums">
                  {{ stu.absent }}
                </TableCell>
                <TableCell class="tabular-nums">
                  {{ stu.totalDays }}
                </TableCell>
                <TableCell>
                  <div class="flex items-center gap-2">
                    <MotionProgressBar
                      :value="stu.present + stu.late"
                      :max="Math.max(1, stu.totalDays)"
                      tone="emerald"
                      class="flex-1"
                    />
                    <span class="w-11 text-right text-xs font-semibold tabular-nums">
                      {{ stu.rate }}%
                    </span>
                  </div>
                </TableCell>
              </TableRow>
              <TableRow v-if="(reportData?.students.length ?? 0) === 0">
                <TableCell colspan="7" class="py-10 text-center text-muted-foreground">
                  No attendance data for this month.
                </TableCell>
              </TableRow>
            </tbody>
          </Table>
        </Card>
      </TabsContent>
    </Tabs>
  </div>
</template>
