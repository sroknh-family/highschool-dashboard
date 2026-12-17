<script setup lang="ts">
import type {
  AnnouncementDTO,
  ClassDTO,
  ClassEnrollmentRequestDTO,
  ClassOverridesResponseDTO,
  DocumentDTO,
  DocumentFolderDTO,
  ReceiptDTO,
  ScheduleSlotDTO,
  StudentClassCatalogDTO,
  StudentPortalMeDTO,
} from '#shared/types/domain'
import { CLASS_GRADES, DOCUMENT_CATEGORIES, normalizeAcademicYear, normalizeClassSubject, WEEKDAYS_SHORT } from '#shared/constants/content'
import { formatClockTime } from '#shared/utils/classSchedule'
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
const { data: classOverrides, refresh: refreshClassOverrides } = useInstantFetch<ClassOverridesResponseDTO>('/api/timetable/overrides', {
  key: 'student-timetable-overrides',
})
const { data: classCatalog, pending: loadingCatalog, refresh: refreshClassCatalog } = useInstantFetch<StudentClassCatalogDTO>('/api/student/class-catalog', {
  key: 'student-class-catalog',
})

useLiveTopics(['payments'], () => {
  void refreshPortalMe()
})

useLiveTopics(['students'], () => {
  void refreshPortalMe()
  void refreshClasses()
  void refreshClassOverrides()
  void refreshClassCatalog()
  void refreshDocuments()
  void refreshDocFolders()
  void refreshAnnouncements()
})

useLiveTopics(['classes'], () => {
  void refreshPortalMe()
  void refreshClasses()
  void refreshClassOverrides()
  void refreshClassCatalog()
  void refreshDocuments()
  void refreshDocFolders()
})

useLiveTopics(['documents'], () => {
  void refreshDocuments()
  void refreshDocFolders()
  void refreshClasses()
})

useLiveTopics(['announcements'], () => {
  void refreshAnnouncements()
})

useLiveTopics(['schedule'], () => {
  void refreshSchedule()
})

useLiveTopics(['settings'], () => {
  void refreshPortalMe()
})

let knownClassIdsSet: Set<string> | null = null
watch(classes, (list) => {
  if (!list)
    return
  const nextIds = new Set(list.map(c => c.id))
  if (knownClassIdsSet === null) {
    knownClassIdsSet = nextIds
    return
  }
  if (!wasRecentLocalMutation(3_000)) {
    for (const cls of list) {
      if (!knownClassIdsSet.has(cls.id)) {
        toast.success(`Enrolled in ${formatClassLabel(cls)}`)
      }
    }
  }
  knownClassIdsSet = nextIds
}, { immediate: true })

let knownReceiptIdsSet: Set<string> | null = null
watch(() => portalMe.value?.receipts, (receipts) => {
  if (!receipts)
    return
  const nextIds = new Set(receipts.map(r => r.id))
  if (knownReceiptIdsSet === null) {
    knownReceiptIdsSet = nextIds
    return
  }
  if (!wasRecentLocalMutation(3_000)) {
    const newest = receipts.find(r => !knownReceiptIdsSet!.has(r.id))
    if (newest) {
      toast.success(`Payment confirmed · ${newest.receipt_number}`, {
        action: {
          label: t('dashboard.viewReceipt'),
          onClick: () => openReceipt(newest),
        },
      })
    }
  }
  knownReceiptIdsSet = nextIds
}, { immediate: true })

const activeTab = ref<'classes' | 'schedule' | 'documents' | 'tuition'>('classes')
const showAllAnnouncements = ref(false)
const showKhqrDialog = ref(false)
const showPayWayDialog = ref(false)
const paywayReturnTranId = ref<string | null>(null)
const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)

const docSearch = ref('')
const docCategory = ref('all')
const selectedDocYear = ref('all')
const currentFolderId = ref<string | null>(null)
const selectedClass = ref('all')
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

watch(docFolders, (list) => {
  if (currentFolderId.value && list && !list.some(f => f.id === currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const isStudentInactive = computed(() => Boolean(portalMe.value?.student && portalMe.value.student.active === false))
const isEnrolledStudent = computed(() => (classes.value?.length ?? 0) > 0)
const enrolledClassIdSet = computed(() => new Set((classes.value ?? []).map(c => c.id)))
const latestAnnouncement = computed(() => announcements.value?.[0] ?? null)
const previousAnnouncements = computed(() => (announcements.value ?? []).slice(1))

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

const unEnrolledCatalogClasses = computed(() =>
  (classCatalog.value?.availableClasses ?? []).filter(c => !enrolledClassIdSet.value.has(c.id)),
)

const catalogGradeOptions = computed(() => {
  const existing = new Set(unEnrolledCatalogClasses.value.map(c => c.grade).filter((g): g is string => Boolean(g)))
  return [
    { value: 'all', label: t('common.allGrades') },
    ...CLASS_GRADES.filter(g => existing.has(g.value)),
  ]
})

const filteredCatalogClasses = computed(() =>
  unEnrolledCatalogClasses.value.filter(cls =>
    catalogGradeFilter.value === 'all' || cls.grade === catalogGradeFilter.value,
  ),
)

const selectedClassObj = computed(() =>
  selectedClass.value === 'all'
    ? null
    : (classes.value ?? []).find(c => c.id === selectedClass.value) ?? null,
)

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
  const activeClassObj = selectedClassObj.value

  return list.filter((folder) => {
    const folderGrade = folder.grade || folder.classInfo?.grade || null
    const folderYear = normalizeAcademicYear(folder.academic_year)

    const matchesYear = selectedDocYear.value === 'all' || folderYear === selectedDocYear.value
    const matchesClass = selectedClass.value === 'all'
      || folder.is_public
      || folder.class_id === selectedClass.value
      || (!folder.class_id && activeClassObj?.grade && folderGrade === activeClassObj.grade)
    const pathLabel = (folderPathMap.value.get(folder.id) || folder.name).toLowerCase()
    const matchesQuery = !q
      || folder.name.toLowerCase().includes(q)
      || pathLabel.includes(q)
      || (folderGrade || '').toLowerCase().includes(q)
      || folderYear.toLowerCase().includes(q)

    return matchesYear && matchesClass && matchesQuery
  })
})

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = docSearch.value.trim().toLowerCase()
  const activeClassObj = selectedClassObj.value

  return list.filter((doc) => {
    const docGrade = doc.grade || doc.classInfo?.grade || null
    const docYear = normalizeAcademicYear(doc.academic_year)

    const matchesCat = docCategory.value === 'all' || doc.category === docCategory.value
    const matchesYear = selectedDocYear.value === 'all' || docYear === selectedDocYear.value
    const matchesClass = selectedClass.value === 'all'
      || doc.is_public
      || doc.class_id === selectedClass.value
      || (!doc.class_id && activeClassObj?.grade && docGrade === activeClassObj.grade)
    const folderLabel = doc.folder_id ? (folderPathMap.value.get(doc.folder_id) || '').toLowerCase() : ''
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || folderLabel.includes(q)
      || (docGrade || '').toLowerCase().includes(q)
      || docYear.toLowerCase().includes(q)
      || (doc.classInfo?.subject ? normalizeClassSubject(doc.classInfo.subject).toLowerCase().includes(q) : false)
      || (doc.classInfo?.group_name || '').toLowerCase().includes(q)
    return matchesCat && matchesYear && matchesClass && matchesQuery
  })
})

const visibleFolderIdSet = computed(() => new Set(filteredFolders.value.map(f => f.id)))

watch([selectedDocYear, selectedClass], () => {
  if (currentFolderId.value && !visibleFolderIdSet.value.has(currentFolderId.value)) {
    currentFolderId.value = null
  }
})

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

function openClassMaterials(classId: string) {
  selectedClass.value = classId
  currentFolderId.value = null
  activeTab.value = 'documents'
}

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

const route = useRoute()
const router = useRouter()

function selectStudentTab(tab: 'classes' | 'schedule' | 'documents' | 'tuition') {
  activeTab.value = tab
  const nextQuery: Record<string, string> = {}
  if (tab !== 'classes') {
    nextQuery.tab = tab
  }
  void router.replace({ query: nextQuery })
}

function syncRouteState() {
  if (route.query.tab === 'tuition' || route.query.tab === 'documents' || route.query.tab === 'classes' || route.query.tab === 'schedule') {
    activeTab.value = route.query.tab
  }
  const returnTran = typeof route.query.payway_tran === 'string' ? route.query.payway_tran.trim() : ''
  if (returnTran) {
    activeTab.value = 'tuition'
    paywayReturnTranId.value = returnTran
    showPayWayDialog.value = true
  }
}

onMounted(() => {
  syncRouteState()
})

watch(() => [route.query.tab, route.query.payway_tran], () => {
  syncRouteState()
})

async function handlePayWaySettled(payload: { receipt: ReceiptDTO | null, receiptId: string | null }) {
  showPayWayDialog.value = false
  paywayReturnTranId.value = null
  if (route.query.payway_tran) {
    void navigateTo({ path: '/student', query: { tab: 'tuition' } }, { replace: true })
  }
  invalidateFetchCache('student-me')
  invalidateFetchCache('admin-payments')
  invalidateFetchCache('admin-summary')
  notifyLiveChange(['payments', 'students'])
  await refreshPortalMe()
  if (payload.receipt) {
    openReceipt(payload.receipt)
  }
  else if (payload.receiptId) {
    viewingReceiptId.value = payload.receiptId
  }
}

function handlePayWayOpenChange(val: boolean) {
  showPayWayDialog.value = val
  if (!val) {
    paywayReturnTranId.value = null
    if (route.query.payway_tran) {
      void navigateTo({ path: '/student', query: { tab: 'tuition' } }, { replace: true })
    }
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <!-- Compact Student Header -->
    <div v-if="portalMe?.student" class="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-lg font-semibold leading-tight tracking-tight">
            {{ portalMe.student.full_name }}
          </h1>
          <span v-if="portalMe.student.student_code" class="font-mono text-xs text-muted-foreground">
            {{ portalMe.student.student_code }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="cls in portalMe.student.classes"
            :key="cls.id"
            type="button"
            class="rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
            @click="openClassMaterials(cls.id)"
          >
            <Badge
              variant="secondary"
              class="cursor-pointer text-[11px] font-normal transition-colors hover:bg-primary/15 hover:text-primary"
            >
              {{ formatClassLabel(cls) }}
            </Badge>
          </button>
          <span v-if="portalMe.student.classes.length === 0" class="text-xs text-muted-foreground">
            Not enrolled in a class yet
          </span>
          <span v-if="portalMe.student.contact || portalMe.student.parent_phone" class="text-xs text-muted-foreground">
            · {{ portalMe.student.contact || portalMe.student.parent_phone }}
          </span>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <button
          v-if="isEnrolledStudent && portalMe.currentPayment"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
          @click="activeTab = 'tuition'"
        >
          <span
            class="size-1.5 rounded-full"
            :class="portalMe.currentPayment.remaining > 0 ? 'bg-destructive' : 'bg-emerald-500'"
          />
          <span v-if="portalMe.currentPayment.status === 'waived'">
            {{ t('status.waived') }}
          </span>
          <span v-else-if="portalMe.currentPayment.remaining > 0" class="text-destructive tabular-nums">
            {{ formatMoney(portalMe.currentPayment.remaining, portalMe.currentPayment.currency) }} due
          </span>
          <span v-else class="text-emerald-600">
            {{ t('status.paid') }}
          </span>
        </button>

        <Button
          v-if="!isStudentInactive"
          type="button"
          variant="outline"
          size="sm"
          class="pressable w-fit"
          @click="openEditProfile"
        >
          <Icon name="i-lucide-user-pen" class="mr-1.5 size-3.5" />
          {{ t('portal.editProfile') }}
        </Button>
      </div>
    </div>

    <!-- Inactive Student Notice -->
    <Alert v-if="isStudentInactive" class="border-amber-500/40 bg-amber-500/5 text-foreground">
      <Icon name="i-lucide-alert-triangle" class="size-4 text-amber-600" />
      <AlertTitle>Student profile inactive</AlertTitle>
      <AlertDescription class="text-xs text-muted-foreground">
        Your enrollment is currently paused or inactive. Contact your teacher to reactivate your student record before joining new classes or making payments.
      </AlertDescription>
    </Alert>

    <!-- 4-Tab Segmented Navigation -->
    <div class="grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1 sm:grid-cols-4">
      <button
        type="button"
        class="flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors"
        :class="activeTab === 'classes' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
        @click="selectStudentTab('classes')"
      >
        <Icon name="i-lucide-book-open" class="size-4" />
        <span>{{ t('nav.classes') }}</span>
      </button>
      <button
        type="button"
        class="flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors"
        :class="activeTab === 'schedule' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
        @click="selectStudentTab('schedule')"
      >
        <Icon name="i-lucide-calendar-days" class="size-4" />
        <span>{{ t('portal.schedule') }}</span>
      </button>
      <button
        type="button"
        class="flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors"
        :class="activeTab === 'documents' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
        @click="selectStudentTab('documents')"
      >
        <Icon name="i-lucide-folder-open" class="size-4" />
        <span>{{ t('nav.documents') }}</span>
      </button>
      <button
        type="button"
        class="flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors"
        :class="activeTab === 'tuition' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
        @click="selectStudentTab('tuition')"
      >
        <Icon name="i-lucide-credit-card" class="size-4" />
        <span>Tuition</span>
        <span
          v-if="portalMe?.currentPayment && portalMe.currentPayment.remaining > 0"
          class="size-1.5 rounded-full bg-destructive"
          aria-hidden="true"
        />
      </button>
    </div>

    <!-- TAB 1: CLASSES & ANNOUNCEMENTS -->
    <div v-if="activeTab === 'classes'" class="space-y-6">
      <section v-if="loadingAnn && !announcements">
        <Skeleton class="h-32 w-full rounded-xl" />
      </section>

      <section v-else-if="latestAnnouncement" class="space-y-2.5">
        <Card class="border-primary/25 bg-primary/5">
          <CardHeader class="space-y-1 pb-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <Badge variant="default">
                  {{ latestAnnouncement.pinned ? 'Pinned' : 'Notice' }}
                </Badge>
                <Badge
                  v-for="cls in (latestAnnouncement.targetClasses?.length ? latestAnnouncement.targetClasses : (latestAnnouncement.classInfo ? [latestAnnouncement.classInfo] : []))"
                  :key="cls.id"
                  variant="outline"
                >
                  {{ formatClassLabel(cls) }}
                </Badge>
                <Badge variant="secondary">
                  {{ announcementCategoryLabel(latestAnnouncement.category) }}
                </Badge>
                <Badge
                  v-if="latestAnnouncement.event_date && latestAnnouncement.start_time && latestAnnouncement.end_time"
                  variant="outline"
                  class="gap-1"
                >
                  <Icon name="i-lucide-calendar-clock" class="size-3" />
                  {{ latestAnnouncement.event_date }} · {{ formatClockTime(latestAnnouncement.start_time) }} – {{ formatClockTime(latestAnnouncement.end_time) }}
                </Badge>
              </div>
              <span class="text-xs text-muted-foreground">{{ formatDate(latestAnnouncement.created_at) }}</span>
            </div>
            <CardTitle class="text-base">
              {{ latestAnnouncement.title }}
            </CardTitle>
          </CardHeader>
          <CardContent class="space-y-2">
            <p class="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
              {{ latestAnnouncement.body }}
            </p>
            <Button
              v-if="previousAnnouncements.length > 0"
              variant="ghost"
              size="sm"
              class="h-8 px-2 text-xs"
              @click="showAllAnnouncements = !showAllAnnouncements"
            >
              {{ showAllAnnouncements ? 'Hide earlier notices' : `${previousAnnouncements.length} earlier notice(s)` }}
            </Button>
          </CardContent>
        </Card>

        <div v-if="showAllAnnouncements && previousAnnouncements.length > 0" class="space-y-2">
          <Card v-for="ann in previousAnnouncements" :key="ann.id">
            <CardHeader class="space-y-1 pb-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span>{{ announcementCategoryLabel(ann.category) }}</span>
                  <Badge
                    v-for="cls in (ann.targetClasses?.length ? ann.targetClasses : (ann.classInfo ? [ann.classInfo] : []))"
                    :key="cls.id"
                    variant="outline"
                    class="text-[10px]"
                  >
                    {{ formatClassLabel(cls) }}
                  </Badge>
                  <Badge
                    v-if="ann.event_date && ann.start_time && ann.end_time"
                    variant="outline"
                    class="gap-1 text-[10px]"
                  >
                    <Icon name="i-lucide-calendar-clock" class="size-2.5" />
                    {{ ann.event_date }} · {{ formatClockTime(ann.start_time) }} – {{ formatClockTime(ann.end_time) }}
                  </Badge>
                </div>
                <span>{{ formatDate(ann.created_at) }}</span>
              </div>
              <CardTitle class="text-sm">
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
      </section>

      <!-- My Enrolled Classes -->
      <section v-if="isEnrolledStudent" class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            My Classes ({{ classes?.length ?? 0 }})
          </h2>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <Card v-for="cls in classes" :key="cls.id" class="flex flex-col justify-between">
            <CardContent class="space-y-3 p-4">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 space-y-0.5">
                  <p class="font-semibold leading-snug">
                    {{ cls.subject }}
                  </p>
                  <p class="text-xs text-muted-foreground">
                    {{ [cls.grade, cls.group_name].filter(Boolean).join(' · ') }}
                  </p>
                </div>
                <span class="shrink-0 text-xs font-semibold text-primary tabular-nums">
                  {{ formatMoney(cls.price, cls.currency) }}/mo
                </span>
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

              <div class="border-t pt-2.5">
                <Button
                  size="sm"
                  variant="outline"
                  class="h-8 w-full text-xs"
                  @click="openClassMaterials(cls.id)"
                >
                  <Icon name="i-lucide-folder-open" class="mr-1.5 size-3.5" />
                  {{ cls.documentCount }} doc(s) · Open materials
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      <!-- Weekly Schedule Chips -->
      <section v-if="(schedule?.length ?? 0) > 0" class="space-y-2">
        <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          Class Schedule
        </h2>
        <div class="flex flex-wrap gap-2">
          <Badge
            v-for="slot in schedule"
            :key="slot.id"
            variant="outline"
            class="px-3 py-1 text-xs font-normal"
          >
            {{ WEEKDAYS_SHORT[slot.weekday] }} {{ formatTime(slot.start_time) }}–{{ formatTime(slot.end_time) }}
            <template v-if="slot.room">
              · {{ slot.room }}
            </template>
          </Badge>
        </div>
      </section>

      <!-- Single Catalog of Available Classes (for 1st, 2nd, 3rd class...) -->
      <section
        v-if="unEnrolledCatalogClasses.length > 0 || loadingCatalog"
        class="space-y-3"
      >
        <div class="space-y-0.5">
          <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            {{ isEnrolledStudent ? 'Join Another Class' : t('portal.applyClassTitle') }}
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
            :key="cls.id"
            class="flex flex-col justify-between"
          >
            <CardContent class="flex h-full flex-col justify-between gap-3 p-4">
              <div class="space-y-2">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0 space-y-0.5">
                    <p class="font-semibold leading-snug">
                      {{ cls.subject }}
                    </p>
                    <p class="text-xs text-muted-foreground">
                      {{ [cls.grade, cls.group_name].filter(Boolean).join(' · ') }}
                    </p>
                  </div>
                  <span class="shrink-0 text-xs font-semibold tabular-nums">
                    {{ formatMoney(cls.price, cls.currency) }}/mo
                  </span>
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
                  Previous request declined — you can re-apply.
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
                    class="h-8 text-xs text-destructive"
                    :disabled="cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id"
                    @click="cancelClassRequest(pendingRequestByClassId.get(cls.id)!)"
                  >
                    {{ cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id ? 'Cancelling...' : t('common.cancel') }}
                  </Button>
                </template>
                <template v-else>
                  <Button
                    size="sm"
                    :variant="isEnrolledStudent ? 'outline' : 'default'"
                    class="pressable w-full"
                    :disabled="isStudentInactive"
                    @click="openApplyDialog(cls)"
                  >
                    {{ t('portal.applyToStudy') }}
                  </Button>
                </template>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>

    <!-- TAB 2: WEEKLY CLASS SCHEDULE (READ-ONLY) -->
    <div v-else-if="activeTab === 'schedule'">
      <TimetableStudentSchedule
        :classes="classes ?? []"
        :announcements="announcements ?? []"
        :overrides="classOverrides?.items ?? []"
        :loading="!classes && !portalMe"
        @open-materials="openClassMaterials"
      />
    </div>

    <!-- TAB 3: DOCUMENTS & FOLDERS -->
    <div v-else-if="activeTab === 'documents'" class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="space-y-0.5">
          <h2 class="text-base font-semibold tracking-tight">
            {{ t('nav.documents') }}
          </h2>
          <p class="text-xs text-muted-foreground">
            {{ studentGradeSummary ? `${studentGradeSummary} · ` : '' }}Current and past academic year materials.
          </p>
        </div>

        <Button
          v-if="selectedClassObj"
          size="sm"
          variant="outline"
          class="h-8 text-xs"
          @click="selectedClass = 'all'"
        >
          {{ formatClassLabel(selectedClassObj) }}
          <Icon name="i-lucide-x" class="ml-1.5 size-3.5" />
        </Button>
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
          <Button variant="ghost" size="sm" class="min-h-9 px-2.5" @click="goBackFolder">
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
          <div class="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Icon name="i-lucide-folder" class="size-4 text-primary" />
            <span>{{ isSearchingDocs ? 'Matching Folders' : (currentFolder ? 'Subfolders' : 'Folders') }}</span>
            <span class="tabular-nums">· {{ displayedFolders.length }}</span>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <button
              v-for="folder in displayedFolders"
              :key="folder.id"
              type="button"
              class="text-left"
              @click="openFolder(folder.id)"
            >
              <Card class="h-full transition-colors hover:border-primary/40">
                <CardContent class="flex items-center justify-between gap-3 p-4">
                  <div class="flex min-w-0 items-center gap-3">
                    <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon name="i-lucide-folder" class="size-5" />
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
          <div class="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Icon name="i-lucide-calendar" class="size-4 text-primary" />
            <span>{{ group.year }}</span>
            <Badge v-if="group.isCurrent" variant="default" class="text-[10px]">
              {{ t('documents.currentYear') }}
            </Badge>
            <Badge v-else-if="group.year !== 'Other'" variant="outline" class="text-[10px]">
              {{ t('documents.pastYear') }}
            </Badge>
            <span class="tabular-nums">· {{ group.docs.length }}</span>
          </div>

          <div class="flex flex-col gap-3">
            <Card v-for="doc in group.docs" :key="doc.id">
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
                    <p v-if="isSearchingDocs && doc.folder_id" class="flex items-center gap-1 text-xs text-primary">
                      <Icon name="i-lucide-folder" class="size-3.5" />
                      <span>{{ folderPathMap.get(doc.folder_id) }}</span>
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
                  <Button variant="outline" class="min-h-10 flex-1 sm:flex-initial sm:px-4" as-child>
                    <a
                      :href="`/api/documents/${doc.id}/download?redirect=1&inline=1`"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="i-lucide-eye" class="mr-2 size-4" />
                      {{ t('common.view') }}
                    </a>
                  </Button>
                  <Button class="min-h-10 flex-1 sm:flex-initial sm:px-5" as-child>
                    <a :href="`/api/documents/${doc.id}/download?redirect=1`">
                      <Icon name="i-lucide-download" class="mr-2 size-4" />
                      {{ t('common.download') }}
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <MotionEmptyState
        v-else
        illustration="empty-docs"
        card
        :description="docSearch || docCategory !== 'all' || selectedDocYear !== 'all' || selectedClass !== 'all' ? 'No documents match your filter.' : (currentFolder ? 'This folder has no files yet.' : 'No class documents have been uploaded yet.')"
      />
    </div>

    <!-- TAB 3: TUITION & RECEIPTS -->
    <div v-else class="space-y-5">
      <Card v-if="!portalMe?.student || !isEnrolledStudent">
        <CardContent class="py-10 text-center text-sm text-muted-foreground">
          Enroll in a class on the Classes tab to view your monthly tuition and payment receipts.
        </CardContent>
      </Card>

      <template v-else>
        <Card>
          <CardHeader class="space-y-1 pb-3">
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
              {{ portalMe.currentMonth }}
              <template v-if="portalMe.currentPayment?.dueDate">
                · {{ t('payments.dueDate') }}: {{ portalMe.currentPayment.dueDate }}
              </template>
            </CardDescription>
          </CardHeader>

          <CardContent class="space-y-4 text-sm">
            <template v-if="portalMe.currentPayment">
              <div class="space-y-2">
                <div class="flex items-center justify-between tabular-nums">
                  <span class="text-muted-foreground">Paid / Total</span>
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
              </div>
            </template>

            <!-- Itemized Enrolled Classes -->
            <div class="space-y-1.5 border-t pt-3 text-xs">
              <p class="font-medium text-muted-foreground">
                Enrolled Classes
              </p>
              <div
                v-for="cls in portalMe.student.classes"
                :key="cls.id"
                class="flex items-center justify-between"
              >
                <span>{{ formatClassLabel(cls) }}</span>
                <span class="font-medium tabular-nums">{{ formatMoney(cls.price, cls.currency) }}</span>
              </div>
              <div v-if="portalMe.student.discount_amount > 0" class="flex items-center justify-between text-emerald-600">
                <span>{{ t('students.discount') }}</span>
                <span class="tabular-nums">-{{ formatMoney(portalMe.student.discount_amount, portalMe.currentPayment?.currency || 'USD') }}</span>
              </div>
              <div v-if="portalMe.student.custom_fee_override !== null" class="flex items-center justify-between text-muted-foreground">
                <span>{{ t('students.customFee') }}</span>
                <span class="tabular-nums">{{ formatMoney(portalMe.student.custom_fee_override, portalMe.currentPayment?.currency || 'USD') }}</span>
              </div>
            </div>

            <div class="flex flex-wrap gap-2">
              <Button
                v-if="!isStudentInactive && portalMe.paywayEnabled && portalMe.currentPayment && portalMe.currentPayment.remaining > 0"
                type="button"
                size="sm"
                class="pressable w-full sm:w-auto"
                @click="paywayReturnTranId = null; showPayWayDialog = true"
              >
                <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
                {{ t('portal.payOnline') }}
              </Button>
              <Button
                v-if="!isStudentInactive && portalMe.paymentQrUrl"
                type="button"
                variant="outline"
                size="sm"
                class="pressable w-full sm:w-auto"
                @click="showKhqrDialog = true"
              >
                <Icon name="i-lucide-qr-code" class="mr-2 size-4 text-primary" />
                {{ portalMe.paywayEnabled ? t('portal.staticKhqr') : t('portal.payKhqr') }}
              </Button>
            </div>
          </CardContent>
        </Card>
      </template>

      <!-- Past Receipts (always visible when student has payment history) -->
      <section v-if="portalMe?.receipts && portalMe.receipts.length > 0" class="space-y-2.5">
        <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          {{ t('portal.pastReceipts') }}
        </h2>
        <div class="grid gap-2.5 sm:grid-cols-2">
          <button
            v-for="rcp in portalMe.receipts"
            :key="rcp.id"
            type="button"
            class="text-left"
            @click="openReceipt(rcp)"
          >
            <Card class="transition-colors hover:border-primary/40">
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
      </section>
    </div>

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
            {{ formatClassLabel(applyingClass) }}
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="submitApplyClass">
          <div class="space-y-1.5">
            <label class="text-sm font-medium">Note for Teacher (Optional)</label>
            <Input
              v-model="applyNote"
              maxlength="300"
              placeholder="e.g. Afternoon session"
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
            Update your name and phone number.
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

    <PaymentsPayWayCheckoutDialog
      :open="showPayWayDialog"
      :month="portalMe?.currentMonth || ''"
      :remaining="portalMe?.currentPayment?.remaining || 0"
      :currency="portalMe?.currentPayment?.currency || 'USD'"
      :school-name="portalMe?.schoolName || 'Class Manager'"
      :is-sandbox="Boolean(portalMe?.paywaySandbox)"
      :initial-tran-id="paywayReturnTranId"
      @update:open="handlePayWayOpenChange"
      @paid="handlePayWaySettled"
    />

    <PaymentsReceiptModal
      :receipt-id="viewingReceiptId"
      :initial-receipt="preloadedReceipt"
      @close="viewingReceiptId = null; preloadedReceipt = null"
    />
  </div>
</template>
