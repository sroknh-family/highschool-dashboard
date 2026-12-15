<script setup lang="ts">
import type { AnnouncementDTO, ClassDTO, ClassEnrollmentRequestDTO, DocumentDTO, DocumentFolderDTO, ReceiptDTO, ScheduleSlotDTO, StudentClassCatalogDTO, StudentPortalMeDTO } from '#shared/types/domain'
import { CLASS_GRADES, CLASS_SUBJECTS, DOCUMENT_CATEGORIES, normalizeAcademicYear, normalizeClassSubject, WEEKDAYS_SHORT } from '#shared/constants/content'
import { toast } from 'vue-sonner'
import { buildFolderPathMap, getFolderBreadcrumb } from '~/utils/documentFolders'

definePageMeta({
  layout: 'student',
  middleware: 'auth',
})

const { t } = useLocale()
const {
  formatBytes,
  formatDate,
  formatTime,
  formatMoney,
  formatClassLabel,
  formatPaymentMethod,
  documentFileIcon,
  documentCategoryLabel,
  announcementCategoryLabel,
} = useFormatters()

const { data: portalMe, refresh: refreshPortalMe } = useInstantFetch<StudentPortalMeDTO>('/api/student/me', {
  key: 'student-me',
})
const { data: announcements, pending: loadingAnn, refresh: refreshAnnouncements } = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
  key: 'student-announcements',
})
const { data: documents, pending: loadingDocs, refresh: refreshDocuments } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'student-documents',
})
const { data: docFolders, pending: loadingFolders, refresh: refreshDocFolders } = useInstantFetch<DocumentFolderDTO[]>('/api/document-folders', {
  key: 'student-document-folders',
})
const { data: schedule, refresh: refreshSchedule } = useInstantFetch<ScheduleSlotDTO[]>('/api/schedule', {
  key: 'student-schedule',
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'student-classes',
})
const { data: classCatalog, pending: loadingCatalog, refresh: refreshClassCatalog } = useInstantFetch<StudentClassCatalogDTO>('/api/student/class-catalog', {
  key: 'student-class-catalog',
})

useLiveTopics(['announcements', 'documents', 'schedule', 'classes', 'settings'], () => {
  void refreshPortalMe()
  void refreshAnnouncements()
  void refreshDocuments()
  void refreshDocFolders()
  void refreshSchedule()
  void refreshClasses()
  void refreshClassCatalog()
})

const catalogGradeFilter = ref('all')
const applyingClass = ref<ClassDTO | null>(null)
const applyNote = ref('')
const submittingApply = ref(false)
const cancellingRequestId = ref<string | null>(null)
const showEditProfile = ref(false)
const savingProfile = ref(false)
const profileForm = reactive({
  full_name: '',
  contact: '',
  parent_phone: '',
  gender: '__none__' as 'male' | 'female' | 'other' | '__none__',
  address: '',
})

const isEnrolledStudent = computed(() => (classes.value?.length ?? 0) > 0)
const enrolledClassIdSet = computed(() => new Set((classes.value ?? []).map(c => c.id)))
const pendingRequestByClassId = computed(() => {
  const map = new Map<string, ClassEnrollmentRequestDTO>()
  for (const req of classCatalog.value?.requests ?? []) {
    if (req.status === 'pending')
      map.set(req.class_id, req)
  }
  return map
})
const latestRejectedByClassId = computed(() => {
  const map = new Map<string, ClassEnrollmentRequestDTO>()
  for (const req of classCatalog.value?.requests ?? []) {
    if (req.status === 'rejected' && !map.has(req.class_id))
      map.set(req.class_id, req)
  }
  return map
})

const catalogGradeOptions = computed(() => {
  const existing = new Set((classCatalog.value?.availableClasses ?? []).map(c => c.grade).filter((g): g is string => Boolean(g)))
  return [
    { value: 'all', label: t('common.allGrades') },
    ...CLASS_GRADES.filter(g => existing.has(g.value)),
  ]
})

const filteredCatalogClasses = computed(() => {
  return (classCatalog.value?.availableClasses ?? []).filter(cls =>
    catalogGradeFilter.value === 'all' || cls.grade === catalogGradeFilter.value,
  )
})

const latestAnnouncement = computed(() => announcements.value?.[0] ?? null)
const previousAnnouncements = computed(() => (announcements.value ?? []).slice(1))
const showAllAnnouncements = ref(false)
const showKhqrDialog = ref(false)
const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)

const docSearch = ref('')
const docCategory = ref('all')
const selectedDocYear = ref('all')
const currentFolderId = ref<string | null>(null)
const selectedSubject = ref<'all' | 'Chemistry' | 'Mathematic'>('all')
const selectedGrade = ref<string>('all')
const selectedClass = ref('all')

watch(docFolders, (list) => {
  if (currentFolderId.value && list && !list.some(f => f.id === currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const folderPathMap = computed(() => buildFolderPathMap(docFolders.value ?? []))
const folderBreadcrumb = computed(() => getFolderBreadcrumb(docFolders.value ?? [], currentFolderId.value))
const currentFolder = computed(() => folderBreadcrumb.value[folderBreadcrumb.value.length - 1] ?? null)
const isSearchingDocs = computed(() => Boolean(docSearch.value.trim()))

const currentAcademicYear = computed(() =>
  normalizeAcademicYear(portalMe.value?.academicYear) || '',
)

const studentGradeSummary = computed(() => {
  const grades = [...new Set((classes.value ?? []).map(c => c.grade).filter((g): g is string => Boolean(g)))]
  return grades.join(', ')
})

const subjectOptions: ReadonlyArray<{ value: 'all' | 'Chemistry' | 'Mathematic', label: string }> = [
  { value: 'all', label: 'All Subjects' },
  ...CLASS_SUBJECTS,
]

const availableGrades = computed(() => {
  const existing = new Set((classes.value ?? []).map(c => c.grade).filter((g): g is string => Boolean(g)))
  return CLASS_GRADES.filter(g => existing.has(g.value))
})

const filteredClasses = computed(() => {
  return (classes.value ?? []).filter((cls) => {
    if (selectedSubject.value !== 'all' && normalizeClassSubject(cls.subject) !== selectedSubject.value)
      return false
    if (selectedGrade.value !== 'all' && cls.grade !== selectedGrade.value)
      return false
    return true
  })
})

const docCategoryOptions = computed(() => [
  { value: 'all', label: 'All' },
  ...DOCUMENT_CATEGORIES.map(c => ({ value: c.value, label: c.label })),
])

const docYearOptions = computed(() => {
  const yearSet = new Set<string>()
  for (const doc of documents.value ?? []) {
    const yr = normalizeAcademicYear(doc.academic_year)
    if (yr)
      yearSet.add(yr)
  }
  for (const folder of docFolders.value ?? []) {
    const yr = normalizeAcademicYear(folder.academic_year)
    if (yr)
      yearSet.add(yr)
  }
  const sorted = [...yearSet].sort((a, b) => b.localeCompare(a))
  return [
    { value: 'all', label: t('documents.allYears') },
    ...sorted.map(yr => ({
      value: yr,
      label: yr === currentAcademicYear.value ? `${yr} · ${t('documents.currentYear')}` : yr,
    })),
  ]
})

const filteredFolders = computed(() => {
  const list = docFolders.value ?? []
  const q = docSearch.value.trim().toLowerCase()
  const activeClassObj = selectedClass.value !== 'all'
    ? (classes.value ?? []).find(c => c.id === selectedClass.value) ?? null
    : null

  return list.filter((folder) => {
    const folderGrade = folder.grade || folder.classInfo?.grade || null
    const folderYear = normalizeAcademicYear(folder.academic_year)

    const matchesYear = selectedDocYear.value === 'all' || folderYear === selectedDocYear.value
    const matchesClass = selectedClass.value === 'all'
      || folder.is_public
      || folder.class_id === selectedClass.value
      || (!folder.class_id && activeClassObj?.grade && folderGrade === activeClassObj.grade)
    const matchesSubject = selectedSubject.value === 'all'
      || folder.is_public
      || !folder.classInfo
      || normalizeClassSubject(folder.classInfo.subject) === selectedSubject.value
    const matchesGrade = selectedGrade.value === 'all' || folder.is_public || folderGrade === selectedGrade.value
    const pathLabel = (folderPathMap.value.get(folder.id) || folder.name).toLowerCase()
    const matchesQuery = !q
      || folder.name.toLowerCase().includes(q)
      || pathLabel.includes(q)
      || (folderGrade || '').toLowerCase().includes(q)
      || folderYear.toLowerCase().includes(q)

    return matchesYear && matchesClass && matchesSubject && matchesGrade && matchesQuery
  })
})

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = docSearch.value.trim().toLowerCase()
  const activeClassObj = selectedClass.value !== 'all'
    ? (classes.value ?? []).find(c => c.id === selectedClass.value) ?? null
    : null

  return list.filter((doc) => {
    const docGrade = doc.grade || doc.classInfo?.grade || null
    const docYear = normalizeAcademicYear(doc.academic_year)

    const matchesCat = docCategory.value === 'all' || doc.category === docCategory.value
    const matchesYear = selectedDocYear.value === 'all' || docYear === selectedDocYear.value
    const matchesClass = selectedClass.value === 'all'
      || doc.is_public
      || doc.class_id === selectedClass.value
      || (!doc.class_id && activeClassObj?.grade && docGrade === activeClassObj.grade)
    const matchesSubject = selectedSubject.value === 'all'
      || doc.is_public
      || !doc.classInfo
      || normalizeClassSubject(doc.classInfo.subject) === selectedSubject.value
    const matchesGrade = selectedGrade.value === 'all' || doc.is_public || docGrade === selectedGrade.value
    const folderLabel = doc.folder_id ? (folderPathMap.value.get(doc.folder_id) || '').toLowerCase() : ''
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || folderLabel.includes(q)
      || (docGrade || '').toLowerCase().includes(q)
      || docYear.toLowerCase().includes(q)
      || (doc.classInfo?.subject || '').toLowerCase().includes(q)
      || (doc.classInfo?.group_name || '').toLowerCase().includes(q)
      || (doc.classInfo?.grade || '').toLowerCase().includes(q)
    return matchesCat && matchesYear && matchesClass && matchesSubject && matchesGrade && matchesQuery
  })
})

const visibleFolderIdSet = computed(() => new Set(filteredFolders.value.map(f => f.id)))

const displayedFolders = computed(() => {
  if (isSearchingDocs.value)
    return filteredFolders.value
  if (!currentFolderId.value)
    return filteredFolders.value.filter(f => !f.parent_id || !visibleFolderIdSet.value.has(f.parent_id))
  return filteredFolders.value.filter(f => f.parent_id === currentFolderId.value)
})

const displayedDocuments = computed(() => {
  if (isSearchingDocs.value)
    return filteredDocuments.value
  if (!currentFolderId.value)
    return filteredDocuments.value.filter(d => !d.folder_id || !visibleFolderIdSet.value.has(d.folder_id))
  return filteredDocuments.value.filter(d => d.folder_id === currentFolderId.value)
})

const groupedDocumentsByYear = computed(() => {
  const groups = new Map<string, DocumentDTO[]>()
  for (const doc of displayedDocuments.value) {
    const key = normalizeAcademicYear(doc.academic_year) || 'Other'
    const existing = groups.get(key)
    if (existing)
      existing.push(doc)
    else
      groups.set(key, [doc])
  }

  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === 'Other')
        return 1
      if (b === 'Other')
        return -1
      return b.localeCompare(a)
    })
    .map(([year, docs]) => ({
      year,
      isCurrent: Boolean(currentAcademicYear.value) && year === currentAcademicYear.value,
      docs,
    }))
})

function openFolder(folderId: string | null) {
  currentFolderId.value = folderId
}

function goBackFolder() {
  if (!currentFolder.value) {
    currentFolderId.value = null
    return
  }
  currentFolderId.value = currentFolder.value.parent_id ?? null
}

function toggleClassFilter(classId: string) {
  selectedClass.value = selectedClass.value === classId ? 'all' : classId
}

function openReceipt(receipt: ReceiptDTO) {
  preloadedReceipt.value = receipt
  viewingReceiptId.value = receipt.id
}

function openApplyDialog(cls: ClassDTO) {
  applyingClass.value = cls
  applyNote.value = ''
}

async function submitApplyClass() {
  const target = applyingClass.value
  if (!target)
    return

  markLocalMutation()
  submittingApply.value = true
  try {
    await $fetch('/api/class-requests', {
      method: 'POST',
      body: {
        class_id: target.id,
        note: applyNote.value.trim() || null,
      },
    })
    applyingClass.value = null
    applyNote.value = ''
    invalidateFetchCache('student-class-catalog')
    invalidateFetchCache('admin-class-requests')
    invalidateFetchCache('admin-summary')
    notifyLiveChange(['approvals', 'classes'])
    await refreshClassCatalog()
    toast.success('Application sent! Waiting for teacher approval.')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to submit class application')
  }
  finally {
    submittingApply.value = false
  }
}

async function cancelClassRequest(req: ClassEnrollmentRequestDTO) {
  markLocalMutation()
  cancellingRequestId.value = req.id
  try {
    await $fetch(`/api/class-requests/${req.id}`, {
      method: 'DELETE',
    })
    invalidateFetchCache('student-class-catalog')
    invalidateFetchCache('admin-class-requests')
    invalidateFetchCache('admin-summary')
    notifyLiveChange(['approvals', 'classes'])
    await refreshClassCatalog()
    toast.success('Application cancelled')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to cancel application')
  }
  finally {
    cancellingRequestId.value = null
  }
}

function openEditProfile() {
  const s = portalMe.value?.student
  if (!s)
    return
  profileForm.full_name = s.full_name || ''
  profileForm.contact = s.contact || ''
  profileForm.parent_phone = s.parent_phone || ''
  profileForm.gender = s.gender || '__none__'
  profileForm.address = s.address || ''
  showEditProfile.value = true
}

async function saveProfile() {
  if (!profileForm.full_name.trim()) {
    toast.error('Please enter your full name')
    return
  }

  markLocalMutation()
  savingProfile.value = true
  try {
    await $fetch('/api/student/profile', {
      method: 'PATCH',
      body: {
        full_name: profileForm.full_name.trim(),
        contact: profileForm.contact.trim() || null,
        parent_phone: profileForm.parent_phone.trim() || null,
        gender: profileForm.gender === '__none__' ? null : profileForm.gender,
        address: profileForm.address.trim() || null,
      },
    })
    showEditProfile.value = false
    invalidateFetchCache('student-me')
    invalidateFetchCache('student-class-catalog')
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-approvals')
    notifyLiveChange(['students', 'approvals'])
    await Promise.all([refreshPortalMe(), refreshClassCatalog()])
    toast.success('Profile updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update profile')
  }
  finally {
    savingProfile.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <!-- My Profile -->
    <MotionReveal v-if="portalMe?.student" as="section">
      <Card class="motion-card">
        <CardContent class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="text-base font-semibold leading-tight">
                {{ portalMe.student.full_name }}
              </p>
              <Badge v-if="portalMe.student.student_code" variant="secondary" class="font-mono text-[11px]">
                {{ portalMe.student.student_code }}
              </Badge>
              <Badge v-if="portalMe.student.classInfo" variant="default" class="text-[11px]">
                {{ formatClassLabel(portalMe.student.classInfo) }}
              </Badge>
              <Badge v-else variant="outline" class="text-[11px]">
                Not enrolled yet
              </Badge>
            </div>
            <p class="text-xs text-muted-foreground">
              {{ portalMe.student.contact || 'No phone/Telegram saved' }}
              <template v-if="portalMe.student.parent_phone">
                · Parent: {{ portalMe.student.parent_phone }}
              </template>
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            class="pressable shrink-0"
            @click="openEditProfile"
          >
            <Icon name="i-lucide-user-pen" class="mr-1.5 size-3.5" />
            {{ t('portal.editProfile') }}
          </Button>
        </CardContent>
      </Card>
    </MotionReveal>

    <!-- Getting Started (for approved students not enrolled in a class yet) -->
    <MotionReveal v-if="portalMe?.student && classes && !isEnrolledStudent" as="section">
      <Card class="motion-card border-primary/30 bg-primary/5">
        <CardHeader class="space-y-1 pb-2">
          <CardTitle class="text-base">
            {{ t('portal.welcomeTitle') }}
          </CardTitle>
          <CardDescription>
            {{ t('portal.welcomeDesc') }}
          </CardDescription>
        </CardHeader>
        <CardContent class="grid gap-2 text-xs sm:grid-cols-2">
          <div class="flex items-center gap-2 rounded-md border bg-background/80 p-2.5">
            <Icon name="i-lucide-user-check" class="size-4 shrink-0 text-primary" />
            <span>1. Tap <strong>{{ t('portal.editProfile') }}</strong> above so your teacher has your real name & phone.</span>
          </div>
          <div class="flex items-center gap-2 rounded-md border bg-background/80 p-2.5">
            <Icon name="i-lucide-send" class="size-4 shrink-0 text-primary" />
            <span>2. Choose a class below and tap <strong>{{ t('portal.applyToStudy') }}</strong>.</span>
          </div>
        </CardContent>
      </Card>
    </MotionReveal>

    <!-- My Tuition Status (shown once enrolled in a class) -->
    <MotionReveal v-if="portalMe?.student && isEnrolledStudent" as="section">
      <Card class="motion-card">
        <CardHeader class="space-y-1 pb-2">
          <div class="flex items-center justify-between gap-2">
            <CardTitle class="text-base">
              {{ t('portal.tuitionTitle') }}
            </CardTitle>
            <Badge
              v-if="portalMe.currentPayment"
              :variant="portalMe.currentPayment.status === 'paid' ? 'default' : portalMe.currentPayment.status === 'waived' ? 'outline' : portalMe.currentPayment.status === 'partial' ? 'secondary' : 'destructive'"
              class="capitalize"
            >
              {{ t(`status.${portalMe.currentPayment.status}` as any) }}
            </Badge>
          </div>
          <CardDescription>
            {{ portalMe.student.full_name }}
            <span v-if="portalMe.student.student_code" class="font-mono">
              · {{ portalMe.student.student_code }}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-3 text-sm">
          <template v-if="portalMe.currentPayment">
            <div class="flex items-center justify-between tabular-nums">
              <span class="text-muted-foreground">{{ portalMe.currentMonth }}</span>
              <span class="font-semibold">
                {{ formatMoney(portalMe.currentPayment.paidAmount, portalMe.currentPayment.currency) }} / {{ formatMoney(portalMe.currentPayment.amount, portalMe.currentPayment.currency) }}
              </span>
            </div>
            <MotionProgressBar
              :value="portalMe.currentPayment.paidAmount"
              :max="portalMe.currentPayment.amount"
              :tone="portalMe.currentPayment.status === 'paid' || portalMe.currentPayment.status === 'waived' ? 'emerald' : portalMe.currentPayment.status === 'partial' ? 'amber' : 'destructive'"
            />
            <div class="flex items-center justify-between text-xs">
              <span class="text-muted-foreground">{{ t('payments.remaining') }}</span>
              <span class="font-semibold tabular-nums" :class="portalMe.currentPayment.remaining > 0 ? 'text-destructive' : 'text-emerald-600'">
                {{ formatMoney(portalMe.currentPayment.remaining, portalMe.currentPayment.currency) }}
              </span>
            </div>
          </template>

          <Button
            v-if="portalMe.paymentQrUrl"
            type="button"
            variant="outline"
            size="sm"
            class="pressable w-full sm:w-auto"
            @click="showKhqrDialog = true"
          >
            <Icon name="i-lucide-qr-code" class="mr-2 size-4 text-primary" />
            {{ t('portal.payKhqr') }}
          </Button>
        </CardContent>
      </Card>
    </MotionReveal>

    <!-- Past Receipts -->
    <MotionReveal v-if="portalMe?.receipts && portalMe.receipts.length > 0" as="section" class="space-y-2">
      <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        {{ t('portal.pastReceipts') }}
      </h2>
      <div class="grid gap-2.5 sm:grid-cols-2">
        <button
          v-for="rcp in portalMe.receipts.slice(0, 6)"
          :key="rcp.id"
          type="button"
          class="text-left"
          @click="openReceipt(rcp)"
        >
          <Card class="motion-card pressable hover:border-primary/40">
            <CardContent class="flex items-center justify-between gap-3 p-3.5 text-sm">
              <div class="min-w-0">
                <p class="font-mono text-xs font-semibold text-primary">
                  {{ rcp.receipt_number }}
                </p>
                <p class="text-xs text-muted-foreground">
                  {{ rcp.period.slice(0, 7) }} · {{ formatPaymentMethod(rcp.payment_method) }}
                </p>
              </div>
              <div class="text-right">
                <p class="font-semibold tabular-nums">
                  {{ formatMoney(rcp.amount_paid, rcp.currency) }}
                </p>
                <p class="text-[11px] text-primary">
                  {{ t('dashboard.viewReceipt') }}
                </p>
              </div>
            </CardContent>
          </Card>
        </button>
      </div>
    </MotionReveal>

    <section v-if="loadingAnn && !announcements">
      <Skeleton class="h-36 w-full rounded-xl" />
    </section>

    <MotionReveal v-else-if="latestAnnouncement" as="section" class="space-y-3">
      <Card class="motion-card border-primary/30 bg-primary/5">
        <CardHeader class="space-y-1 pb-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <Badge variant="default">
                {{ latestAnnouncement.pinned ? 'Pinned Announcement' : 'Latest Announcement' }}
              </Badge>
              <Badge v-if="latestAnnouncement.classInfo" variant="outline">
                {{ formatClassLabel(latestAnnouncement.classInfo) }}
              </Badge>
              <Badge variant="secondary">
                {{ announcementCategoryLabel(latestAnnouncement.category) }}
              </Badge>
            </div>
            <span class="text-xs text-muted-foreground">
              {{ formatDate(latestAnnouncement.created_at) }}
            </span>
          </div>
          <CardTitle class="text-lg">
            {{ latestAnnouncement.title }}
          </CardTitle>
        </CardHeader>
        <CardContent class="space-y-3">
          <p class="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
            {{ latestAnnouncement.body }}
          </p>
          <Button
            v-if="previousAnnouncements.length > 0"
            variant="ghost"
            size="sm"
            class="pressable min-h-10 px-3 text-xs"
            @click="showAllAnnouncements = !showAllAnnouncements"
          >
            {{ showAllAnnouncements ? 'Hide previous announcements' : `View ${previousAnnouncements.length} earlier announcement(s)` }}
          </Button>
        </CardContent>
      </Card>

      <Transition name="fade-swap">
        <div v-if="showAllAnnouncements && previousAnnouncements.length > 0" class="flex flex-col gap-2.5">
          <Card v-for="ann in previousAnnouncements" :key="ann.id" class="motion-card">
            <CardHeader class="space-y-1 pb-2">
              <div class="flex items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <Badge v-if="ann.classInfo" variant="outline">
                    {{ formatClassLabel(ann.classInfo) }}
                  </Badge>
                  <Badge variant="secondary">
                    {{ announcementCategoryLabel(ann.category) }}
                  </Badge>
                </div>
                <span class="text-xs text-muted-foreground">{{ formatDate(ann.created_at) }}</span>
              </div>
              <CardTitle class="text-base">
                {{ ann.title }}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p class="whitespace-pre-line text-sm text-muted-foreground">
                {{ ann.body }}
              </p>
            </CardContent>
          </Card>
        </div>
      </Transition>
    </MotionReveal>

    <MotionReveal v-if="(schedule?.length ?? 0) > 0" as="section" :delay="70" class="space-y-2">
      <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Class Schedule
      </h2>
      <div class="flex flex-wrap gap-2">
        <Badge
          v-for="slot in schedule"
          :key="slot.id"
          variant="outline"
          class="px-3 py-1.5 text-sm font-normal"
        >
          {{ WEEKDAYS_SHORT[slot.weekday] }} {{ formatTime(slot.start_time) }}–{{ formatTime(slot.end_time) }}
          <template v-if="slot.room">
            · {{ slot.room }}
          </template>
        </Badge>
      </div>
    </MotionReveal>

    <MotionReveal v-if="(classes?.length ?? 0) > 0" as="section" :delay="100" class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          {{ (classes?.length ?? 0) === 1 ? 'My Class' : 'My Classes' }}
        </h2>
        <Button
          v-if="selectedClass !== 'all' || selectedSubject !== 'all' || selectedGrade !== 'all'"
          variant="ghost"
          size="sm"
          class="pressable h-7 px-2 text-xs"
          @click="selectedClass = 'all'; selectedSubject = 'all'; selectedGrade = 'all'"
        >
          Show All Classes
        </Button>
      </div>

      <div v-if="(classes?.length ?? 0) > 1" class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <MotionFilterPills v-model="selectedSubject" :options="subjectOptions" button-class="min-h-9" />
        <Select v-if="availableGrades.length > 0" v-model="selectedGrade">
          <SelectTrigger class="sm:w-40">
            <SelectValue :placeholder="t('common.allGrades')" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {{ t('common.allGrades') }}
            </SelectItem>
            <SelectItem v-for="g in availableGrades" :key="g.value" :value="g.value">
              {{ g.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <button
          v-for="cls in filteredClasses"
          :key="cls.id"
          type="button"
          class="text-left"
          @click="toggleClassFilter(cls.id)"
        >
          <Card
            class="motion-card pressable h-full"
            :class="selectedClass === cls.id ? 'border-primary bg-primary/5' : ''"
          >
            <CardContent class="space-y-2 p-4">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 space-y-1">
                  <p class="font-semibold leading-snug">
                    {{ cls.subject }}
                  </p>
                  <p v-if="cls.group_name" class="text-xs font-medium text-primary">
                    {{ cls.group_name }}
                  </p>
                  <Badge v-if="cls.grade" variant="outline" class="text-[11px]">
                    {{ cls.grade }}
                  </Badge>
                </div>
                <Badge variant="secondary" class="shrink-0 tabular-nums">
                  {{ formatMoney(cls.price, cls.currency) }}
                </Badge>
              </div>
              <div class="space-y-1 text-xs text-muted-foreground">
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-user" class="size-3.5 shrink-0" />
                  <span>{{ cls.teacher_name }}</span>
                </p>
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-clock" class="size-3.5 shrink-0" />
                  <span>{{ cls.schedule_time }}</span>
                </p>
              </div>
              <div class="pt-0.5 text-xs font-medium text-primary">
                {{ cls.documentCount }} doc(s) · {{ selectedClass === cls.id ? 'Filtered (tap to clear)' : 'Tap to filter docs' }}
              </div>
            </CardContent>
          </Card>
        </button>
      </div>
    </MotionReveal>

    <MotionReveal v-else-if="classes && classes.length === 0" as="section" :delay="100">
      <Card class="motion-card border-dashed">
        <CardContent class="flex items-center gap-3 p-4 text-sm text-muted-foreground">
          <Icon name="i-lucide-book-open" class="size-4 shrink-0 text-primary" />
          <span>General announcements and shared handouts appear below. Apply to study a class below, and your class-specific materials will unlock once your teacher approves.</span>
        </CardContent>
      </Card>
    </MotionReveal>

    <!-- Apply to Join a Class (top position when not yet enrolled) -->
    <MotionReveal
      v-if="!isEnrolledStudent && ((classCatalog?.availableClasses.length ?? 0) > 0 || loadingCatalog)"
      as="section"
      :delay="115"
      class="space-y-3"
    >
      <div class="space-y-0.5">
        <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          {{ t('portal.applyClassTitle') }}
        </h2>
        <p class="text-xs text-muted-foreground">
          {{ t('portal.applyClassDesc') }}
        </p>
      </div>

      <MotionFilterPills
        v-if="catalogGradeOptions.length > 2"
        v-model="catalogGradeFilter"
        :options="catalogGradeOptions"
        button-class="min-h-9"
      />

      <MotionCardSkeleton v-if="loadingCatalog && !classCatalog" :count="2" />

      <div v-else class="grid gap-3 sm:grid-cols-2">
        <Card
          v-for="cls in filteredCatalogClasses"
          :key="`catalog-top-${cls.id}`"
          class="motion-card"
        >
          <CardContent class="flex h-full flex-col justify-between gap-3 p-4">
            <div class="space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 space-y-1">
                  <p class="font-semibold leading-snug">
                    {{ cls.subject }}
                  </p>
                  <p v-if="cls.group_name" class="text-xs font-medium text-primary">
                    {{ cls.group_name }}
                  </p>
                  <Badge v-if="cls.grade" variant="outline" class="text-[11px]">
                    {{ cls.grade }}
                  </Badge>
                </div>
                <Badge variant="secondary" class="shrink-0 tabular-nums">
                  {{ formatMoney(cls.price, cls.currency) }}
                </Badge>
              </div>
              <div class="space-y-1 text-xs text-muted-foreground">
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-user" class="size-3.5 shrink-0" />
                  <span>{{ cls.teacher_name }}</span>
                </p>
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-clock" class="size-3.5 shrink-0" />
                  <span>{{ cls.schedule_time }}</span>
                </p>
              </div>
              <p v-if="latestRejectedByClassId.has(cls.id) && !pendingRequestByClassId.has(cls.id)" class="text-[11px] text-amber-600">
                Previous application declined — you can re-apply anytime.
              </p>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
              <template v-if="pendingRequestByClassId.get(cls.id)">
                <Badge variant="secondary">
                  {{ t('portal.pendingApproval') }}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  class="pressable h-8 text-xs text-destructive"
                  :disabled="cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id"
                  @click="cancelClassRequest(pendingRequestByClassId.get(cls.id)!)"
                >
                  {{ cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id ? 'Cancelling...' : t('common.cancel') }}
                </Button>
              </template>
              <template v-else>
                <Button
                  size="sm"
                  class="pressable w-full sm:w-auto"
                  @click="openApplyDialog(cls)"
                >
                  <Icon name="i-lucide-send" class="mr-1.5 size-3.5" />
                  {{ t('portal.applyToStudy') }}
                </Button>
              </template>
            </div>
          </CardContent>
        </Card>
      </div>
    </MotionReveal>

    <MotionReveal as="section" :delay="130" class="space-y-3">
      <div class="space-y-0.5">
        <h2 class="text-lg font-semibold tracking-tight">
          {{ t('nav.documents') }}
        </h2>
        <p class="text-xs text-muted-foreground">
          {{ studentGradeSummary ? `${studentGradeSummary} · ` : '' }}Browse current and past academic year materials.
        </p>
      </div>

      <div class="space-y-2.5">
        <MotionFilterPills
          v-if="docYearOptions.length > 2"
          v-model="selectedDocYear"
          :options="docYearOptions"
          button-class="min-h-9"
        />
        <Input
          v-model="docSearch"
          placeholder="Search folders, handouts, worksheets, year..."
          class="h-11"
        />
        <MotionFilterPills
          v-model="docCategory"
          :options="docCategoryOptions"
          button-class="min-h-9"
        />
      </div>

      <!-- Folder Breadcrumb Bar -->
      <div
        v-if="currentFolder && !isSearchingDocs"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2"
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" class="pressable min-h-10 px-2.5" @click="goBackFolder">
            <Icon name="i-lucide-arrow-left" class="mr-1.5 size-4" />
            {{ t('documents.back') }}
          </Button>
          <span class="text-muted-foreground">|</span>
          <button
            type="button"
            class="rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            @click="openFolder(null)"
          >
            {{ t('documents.allFolders') }}
          </button>
          <template v-for="(crumb, idx) in folderBreadcrumb" :key="crumb.id">
            <Icon name="i-lucide-chevron-right" class="size-3.5 text-muted-foreground" />
            <button
              type="button"
              class="rounded px-2 py-1 text-xs font-medium transition-colors"
              :class="idx === folderBreadcrumb.length - 1 ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
              @click="openFolder(crumb.id)"
            >
              {{ crumb.name }}
            </button>
          </template>
        </div>
        <div class="flex flex-wrap items-center gap-1">
          <Badge v-if="currentFolder.is_public" variant="default" class="text-[10px]">
            {{ t('documents.public') }}
          </Badge>
          <Badge v-if="currentFolder.grade" variant="outline" class="text-[10px]">
            {{ currentFolder.grade }}
          </Badge>
        </div>
      </div>

      <MotionCardSkeleton v-if="(loadingDocs && !documents) || (loadingFolders && !docFolders)" :count="2" />

      <div v-else-if="displayedFolders.length > 0 || groupedDocumentsByYear.length > 0" class="space-y-5">
        <!-- Folder Cards -->
        <div v-if="displayedFolders.length > 0" class="space-y-2.5">
          <div class="flex items-center gap-2">
            <Icon name="i-lucide-folder" class="size-4 text-primary" />
            <h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {{ isSearchingDocs ? 'Matching Folders' : (currentFolder ? 'Subfolders' : 'Folders') }}
            </h3>
            <span class="text-xs text-muted-foreground tabular-nums">
              · {{ displayedFolders.length }}
            </span>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <button
              v-for="folder in displayedFolders"
              :key="folder.id"
              type="button"
              class="text-left"
              @click="openFolder(folder.id)"
            >
              <Card class="motion-card pressable h-full transition-colors hover:border-primary/40">
                <CardContent class="flex items-center justify-between gap-3 p-4">
                  <div class="flex min-w-0 items-center gap-3">
                    <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon :name="folder.is_public ? 'i-lucide-folder-heart' : 'i-lucide-folder'" class="size-5" />
                    </div>
                    <div class="min-w-0 space-y-1">
                      <p class="truncate font-semibold leading-snug">
                        {{ folder.name }}
                      </p>
                      <p v-if="isSearchingDocs && folder.parent_id" class="truncate text-[11px] text-muted-foreground">
                        {{ folderPathMap.get(folder.id) }}
                      </p>
                      <div class="flex flex-wrap items-center gap-1">
                        <Badge v-if="folder.is_public" variant="default" class="text-[10px]">
                          {{ t('documents.public') }}
                        </Badge>
                        <Badge v-if="folder.grade" variant="outline" class="text-[10px]">
                          {{ folder.grade }}
                        </Badge>
                        <Badge v-if="folder.academic_year" variant="outline" class="font-mono text-[10px]">
                          {{ folder.academic_year }}
                        </Badge>
                      </div>
                      <p class="text-xs text-muted-foreground tabular-nums">
                        {{ folder.subfolderCount > 0 ? `${folder.subfolderCount} folder(s) · ` : '' }}{{ folder.documentCount }} file(s)
                      </p>
                    </div>
                  </div>
                  <Icon name="i-lucide-chevron-right" class="size-4 shrink-0 text-muted-foreground" />
                </CardContent>
              </Card>
            </button>
          </div>
        </div>

        <!-- Files grouped by Academic Year -->
        <div
          v-for="group in groupedDocumentsByYear"
          :key="group.year"
          class="space-y-2.5"
        >
          <div class="flex items-center gap-2">
            <Icon name="i-lucide-calendar" class="size-4 text-primary" />
            <h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {{ group.year }}
            </h3>
            <Badge v-if="group.isCurrent" variant="default" class="text-[10px]">
              {{ t('documents.currentYear') }}
            </Badge>
            <Badge v-else-if="group.year !== 'Other'" variant="outline" class="text-[10px]">
              {{ t('documents.pastYear') }}
            </Badge>
            <span class="text-xs text-muted-foreground tabular-nums">
              · {{ group.docs.length }}
            </span>
          </div>

          <TransitionGroup name="list" tag="div" class="flex flex-col gap-3">
            <Card v-for="doc in group.docs" :key="doc.id" class="motion-card">
              <CardContent class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div class="flex items-start gap-3">
                  <Icon :name="documentFileIcon(doc.mime_type, doc.title)" class="mt-1 size-5 shrink-0 text-primary" />
                  <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <p class="font-medium leading-snug">
                        {{ doc.title }}
                      </p>
                      <Badge v-if="doc.is_public" variant="default" class="text-xs">
                        {{ t('documents.public') }}
                      </Badge>
                      <Badge v-if="doc.grade" variant="outline" class="text-xs">
                        {{ doc.grade }}
                      </Badge>
                      <Badge v-if="doc.academic_year" variant="outline" class="font-mono text-[11px]">
                        {{ doc.academic_year }}
                      </Badge>
                      <Badge v-if="doc.classInfo" variant="outline" class="text-xs">
                        {{ formatClassLabel(doc.classInfo) }}
                      </Badge>
                      <Badge variant="secondary" class="text-xs">
                        {{ documentCategoryLabel(doc.category) }}
                      </Badge>
                    </div>
                    <p v-if="isSearchingDocs && doc.folder_id" class="text-xs text-primary">
                      📁 {{ folderPathMap.get(doc.folder_id) }}
                    </p>
                    <p v-if="doc.description" class="text-sm text-muted-foreground">
                      {{ doc.description }}
                    </p>
                    <p class="text-xs text-muted-foreground">
                      {{ formatDate(doc.created_at) }} · {{ formatBytes(doc.size_bytes) }}
                    </p>
                  </div>
                </div>
                <div class="flex flex-wrap gap-2 sm:shrink-0">
                  <Button
                    variant="outline"
                    class="pressable min-h-11 flex-1 sm:flex-initial sm:px-4"
                    as-child
                  >
                    <a
                      :href="`/api/documents/${doc.id}/download?redirect=1&inline=1`"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="i-lucide-eye" class="mr-2 size-4" />
                      {{ t('common.view') }}
                    </a>
                  </Button>
                  <Button
                    class="pressable min-h-11 flex-1 sm:flex-initial sm:px-5"
                    as-child
                  >
                    <a :href="`/api/documents/${doc.id}/download?redirect=1`">
                      <Icon name="i-lucide-download" class="mr-2 size-4" />
                      {{ t('common.download') }}
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TransitionGroup>
        </div>
      </div>

      <MotionEmptyState
        v-else
        illustration="empty-docs"
        card
        :description="docSearch || docCategory !== 'all' || selectedDocYear !== 'all' || selectedClass !== 'all' || selectedSubject !== 'all' || selectedGrade !== 'all' ? 'No documents match your filter.' : (currentFolder ? 'This folder has no files yet.' : 'No class documents have been uploaded yet.')"
      />
    </MotionReveal>

    <!-- Browse / Switch Classes (placed below documents when already enrolled) -->
    <MotionReveal
      v-if="isEnrolledStudent && ((classCatalog?.availableClasses.length ?? 0) > 0 || loadingCatalog)"
      as="section"
      :delay="150"
      class="space-y-3"
    >
      <div class="space-y-0.5">
        <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          {{ t('portal.applyClassTitle') }}
        </h2>
        <p class="text-xs text-muted-foreground">
          {{ t('portal.applyClassDesc') }}
        </p>
      </div>

      <MotionFilterPills
        v-if="catalogGradeOptions.length > 2"
        v-model="catalogGradeFilter"
        :options="catalogGradeOptions"
        button-class="min-h-9"
      />

      <div class="grid gap-3 sm:grid-cols-2">
        <Card
          v-for="cls in filteredCatalogClasses"
          :key="`catalog-bottom-${cls.id}`"
          class="motion-card"
        >
          <CardContent class="flex h-full flex-col justify-between gap-3 p-4">
            <div class="space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 space-y-1">
                  <p class="font-semibold leading-snug">
                    {{ cls.subject }}
                  </p>
                  <p v-if="cls.group_name" class="text-xs font-medium text-primary">
                    {{ cls.group_name }}
                  </p>
                  <Badge v-if="cls.grade" variant="outline" class="text-[11px]">
                    {{ cls.grade }}
                  </Badge>
                </div>
                <Badge variant="secondary" class="shrink-0 tabular-nums">
                  {{ formatMoney(cls.price, cls.currency) }}
                </Badge>
              </div>
              <div class="space-y-1 text-xs text-muted-foreground">
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-user" class="size-3.5 shrink-0" />
                  <span>{{ cls.teacher_name }}</span>
                </p>
                <p class="flex items-center gap-1.5">
                  <Icon name="i-lucide-clock" class="size-3.5 shrink-0" />
                  <span>{{ cls.schedule_time }}</span>
                </p>
              </div>
              <p v-if="latestRejectedByClassId.has(cls.id) && !pendingRequestByClassId.has(cls.id)" class="text-[11px] text-amber-600">
                Previous application declined — you can re-apply anytime.
              </p>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
              <template v-if="enrolledClassIdSet.has(cls.id)">
                <Badge variant="default">
                  <Icon name="i-lucide-check-circle-2" class="mr-1 size-3.5" />
                  {{ t('portal.enrolled') }}
                </Badge>
              </template>
              <template v-else-if="pendingRequestByClassId.get(cls.id)">
                <Badge variant="secondary">
                  {{ t('portal.pendingApproval') }}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  class="pressable h-8 text-xs text-destructive"
                  :disabled="cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id"
                  @click="cancelClassRequest(pendingRequestByClassId.get(cls.id)!)"
                >
                  {{ cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id ? 'Cancelling...' : t('common.cancel') }}
                </Button>
              </template>
              <template v-else>
                <Button
                  size="sm"
                  variant="outline"
                  class="pressable w-full sm:w-auto"
                  @click="openApplyDialog(cls)"
                >
                  <Icon name="i-lucide-send" class="mr-1.5 size-3.5" />
                  {{ t('portal.applyToStudy') }}
                </Button>
              </template>
            </div>
          </CardContent>
        </Card>
      </div>
    </MotionReveal>

    <!-- KHQR Payment Dialog -->
    <Dialog v-model:open="showKhqrDialog">
      <DialogContent class="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{{ t('portal.payKhqr') }}</DialogTitle>
          <DialogDescription>
            {{ portalMe?.schoolName }}
          </DialogDescription>
        </DialogHeader>
        <div class="flex flex-col items-center gap-3 py-2">
          <img
            v-if="portalMe?.paymentQrUrl"
            :src="portalMe.paymentQrUrl"
            alt="KHQR Payment Code"
            class="max-h-80 w-full rounded-xl border object-contain p-2"
          >
          <p v-if="portalMe?.currentPayment && portalMe.currentPayment.remaining > 0" class="text-sm font-semibold tabular-nums">
            {{ t('payments.remaining') }}: {{ formatMoney(portalMe.currentPayment.remaining, portalMe.currentPayment.currency) }}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" @click="showKhqrDialog = false">
            {{ t('common.close') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Apply to Study Dialog -->
    <Dialog :open="Boolean(applyingClass)" @update:open="val => { if (!val) applyingClass = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{{ t('portal.applyToStudy') }}</DialogTitle>
          <DialogDescription v-if="applyingClass">
            {{ applyingClass.subject }}
            <template v-if="applyingClass.group_name">
              · {{ applyingClass.group_name }}
            </template>
            <template v-if="applyingClass.grade">
              ({{ applyingClass.grade }})
            </template>
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="submitApplyClass">
          <div class="space-y-1.5">
            <label class="text-sm font-medium">Note for Teacher (Optional)</label>
            <Input
              v-model="applyNote"
              maxlength="300"
              placeholder="e.g. Grade 9B, afternoon session"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" :disabled="submittingApply" @click="applyingClass = null">
              {{ t('common.cancel') }}
            </Button>
            <Button type="submit" class="pressable" :disabled="submittingApply">
              {{ submittingApply ? 'Sending...' : t('portal.applyToStudy') }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <!-- Edit My Student Profile Dialog -->
    <Dialog v-model:open="showEditProfile">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{{ t('portal.profileTitle') }}</DialogTitle>
          <DialogDescription>
            Keep your real name and phone updated so your teacher can recognize you.
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-3" @submit.prevent="saveProfile">
          <div class="space-y-1">
            <label class="text-xs font-medium">{{ t('students.fullName') }}</label>
            <Input v-model="profileForm.full_name" required maxlength="120" placeholder="Your full name" />
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1">
              <label class="text-xs font-medium">{{ t('students.contact') }}</label>
              <Input v-model="profileForm.contact" maxlength="120" placeholder="012 345 678 / @user" />
            </div>
            <div class="space-y-1">
              <label class="text-xs font-medium">{{ t('students.parentPhone') }}</label>
              <Input v-model="profileForm.parent_phone" maxlength="60" placeholder="Parent phone" />
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1">
              <label class="text-xs font-medium">{{ t('students.gender') }}</label>
              <Select v-model="profileForm.gender">
                <SelectTrigger>
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    Not set
                  </SelectItem>
                  <SelectItem value="male">
                    {{ t('students.genderMale') }}
                  </SelectItem>
                  <SelectItem value="female">
                    {{ t('students.genderFemale') }}
                  </SelectItem>
                  <SelectItem value="other">
                    {{ t('students.genderOther') }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-1">
              <label class="text-xs font-medium">{{ t('students.address') }}</label>
              <Input v-model="profileForm.address" maxlength="240" placeholder="Optional address" />
            </div>
          </div>
          <DialogFooter class="pt-2">
            <Button type="button" variant="outline" :disabled="savingProfile" @click="showEditProfile = false">
              {{ t('common.cancel') }}
            </Button>
            <Button type="submit" class="pressable" :disabled="savingProfile">
              {{ savingProfile ? 'Saving...' : t('common.save') }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <PaymentsReceiptModal
      :receipt-id="viewingReceiptId"
      :initial-receipt="preloadedReceipt"
      @close="viewingReceiptId = null; preloadedReceipt = null"
    />
  </div>
</template>
