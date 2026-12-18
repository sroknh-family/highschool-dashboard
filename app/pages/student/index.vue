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
import type { AuthUser } from '~/composables/useAuth'
import { CLASS_GRADES, DOCUMENT_CATEGORIES, normalizeAcademicYear, normalizeClassSubject } from '#shared/constants/content'
import { toast } from 'vue-sonner'
import { buildFolderPathMap, getFolderBreadcrumb } from '~/utils/documentFolders'
import { studentLink, studentLogout, studentView } from '~/utils/studentNavigation'
import { cambodiaClock, getDatedStudentSessions, getStudentSessions, nextStudentSession, offsetSchoolDate } from '~/utils/studentSchedule'

definePageMeta({
  layout: 'student',
  middleware: 'auth',
})

const { t, locale } = useLocale()
const { s } = useStudentCopy()
const {
  formatDate,
  formatTime,
  formatMoney,
  formatClassLabel,
  formatPaymentMethod,
  documentCategoryLabel,
  announcementCategoryLabel,
} = useFormatters()

const { data: portalMe, pending: loadingPortal, error: portalError, refresh: refreshPortalMe } = useInstantFetch<StudentPortalMeDTO>('/api/student/me', {
  key: 'student-me',
  hydrateFromPayload: true,
})
const { data: announcements, error: annError, pending: loadingAnn, refresh: refreshAnnouncements } = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
  key: 'student-announcements',
  hydrateFromPayload: true,
})
const { data: documents, error: docError, pending: loadingDocs, refresh: refreshDocuments } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'student-documents',
  hydrateFromPayload: true,
})
const { data: docFolders, error: folderError, pending: loadingFolders, refresh: refreshDocFolders } = useInstantFetch<DocumentFolderDTO[]>('/api/document-folders', {
  key: 'student-document-folders',
  hydrateFromPayload: true,
})
const { data: schedule, error: scheduleError, refresh: refreshSchedule } = useInstantFetch<ScheduleSlotDTO[]>('/api/schedule', {
  key: 'student-schedule',
  hydrateFromPayload: true,
})
const { data: classes, pending: loadingClasses, error: classError, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'student-classes',
  hydrateFromPayload: true,
})
const { data: classOverrides, error: overrideError, refresh: refreshClassOverrides } = useInstantFetch<ClassOverridesResponseDTO>('/api/timetable/overrides', {
  key: 'student-timetable-overrides',
  hydrateFromPayload: true,
})
const { data: classCatalog, error: catalogError, pending: loadingCatalog, refresh: refreshClassCatalog } = useInstantFetch<StudentClassCatalogDTO>('/api/student/class-catalog', {
  key: 'student-class-catalog',
  hydrateFromPayload: true,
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
  void refreshAnnouncements()
})

useLiveTopics(['documents'], () => {
  void refreshDocuments()
  void refreshDocFolders()
  void refreshClasses()
})

useLiveTopics(['approvals'], () => {
  void refreshPortalMe()
  void refreshClasses()
  void refreshClassCatalog()
  void refreshClassOverrides()
  void refreshDocuments()
  void refreshDocFolders()
  void refreshAnnouncements()
})

useLiveTopics(['announcements'], () => {
  void refreshAnnouncements()
})

useLiveTopics(['schedule', 'timetable'], () => {
  void refreshSchedule()
  void refreshClassOverrides()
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

const showKhqrDialog = ref(false)
const showPayWayDialog = ref(false)
const paywayReturnTranId = ref<string | null>(null)
const paywayMonth = ref('')
const paywayRemaining = ref(0)
const paywayCurrency = ref('USD')
const paywayMethod = ref<'card' | 'khqr'>('card')
const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)

const docSearch = ref('')
const docCategory = ref('all')
const selectedDocYear = ref('all')
const currentFolderId = ref<string | null>(null)
const selectedClass = ref('all')
const catalogGradeFilter = ref('all')
const catalogSearch = ref('')
const selectedDocGrade = ref('all')
const selectedDocSubject = ref('all')
const savedOnly = ref(false)
const { data: user } = useNuxtData<AuthUser>('auth-me')
const logout = inject(studentLogout)
const savedDocumentIds = useStudentDeviceIds(() => user.value?.id, 'saved-documents')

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
const hasStudentClasses = computed(() => isEnrolledStudent.value || (portalMe.value?.student?.classes?.length ?? 0) > 0)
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

watch(catalogGradeOptions, (options) => {
  if (catalogGradeFilter.value !== 'all' && !options.some(opt => opt.value === catalogGradeFilter.value)) {
    catalogGradeFilter.value = 'all'
  }
})

const filteredCatalogClasses = computed(() =>
  unEnrolledCatalogClasses.value.filter(cls =>
    (catalogGradeFilter.value === 'all' || cls.grade === catalogGradeFilter.value)
    && formatClassLabel(cls).toLowerCase().concat(' ', cls.teacher_name.toLowerCase()).includes(catalogSearch.value.trim().toLowerCase()),
  ),
)

const selectedClassObj = computed(() =>
  selectedClass.value === 'all'
    ? null
    : (classes.value ?? []).find(c => c.id === selectedClass.value) ?? null,
)

const folderByIdMap = computed(() => new Map((docFolders.value ?? []).map(f => [f.id, f])))

function resolveFolderEffectiveScope(folderId: string | null | undefined) {
  let classId: string | null = null
  let grade: string | null = null
  let isPublic = false
  const visited = new Set<string>()
  let cursor = folderId ?? null
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor)
    const folder = folderByIdMap.value.get(cursor)
    if (!folder)
      break
    if (folder.is_public)
      isPublic = true
    if (!classId && folder.class_id)
      classId = folder.class_id
    if (!grade && (folder.grade || folder.classInfo?.grade))
      grade = folder.grade || folder.classInfo?.grade || null
    cursor = folder.parent_id ?? null
  }
  return { classId, grade, isPublic }
}

const folderPathMap = computed(() => buildFolderPathMap(docFolders.value ?? []))
const folderBreadcrumb = computed(() => getFolderBreadcrumb(docFolders.value ?? [], currentFolderId.value))
const currentFolder = computed(() => folderBreadcrumb.value[folderBreadcrumb.value.length - 1] ?? null)
const isSearchingDocs = computed(() => Boolean(docSearch.value.trim()))
const isFilteredDocs = computed(() =>
  isSearchingDocs.value
  || savedOnly.value
  || docCategory.value !== 'all'
  || selectedDocGrade.value !== 'all'
  || selectedDocSubject.value !== 'all',
)

const currentAcademicYear = computed(() =>
  normalizeAcademicYear(portalMe.value?.academicYear) || '',
)

const docCategoryOptions = computed(() => [
  { value: 'all', label: s('all') },
  ...DOCUMENT_CATEGORIES.map(c => ({ value: c.value, label: documentCategoryLabel(c.value) })),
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
    const inherited = resolveFolderEffectiveScope(folder.id)
    const folderClassId = folder.class_id ?? inherited.classId
    const folderGrade = folder.grade || folder.classInfo?.grade || inherited.grade || null
    const folderYear = normalizeAcademicYear(folder.academic_year)

    const matchesYear = selectedDocYear.value === 'all' || folderYear === selectedDocYear.value
    const matchesClass = selectedClass.value === 'all'
      || folderClassId === selectedClass.value
      || (!folderClassId && activeClassObj?.grade && folderGrade === activeClassObj.grade)
      || (folder.is_public && !folderGrade && !folderClassId)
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
    const inherited = doc.folder_id ? resolveFolderEffectiveScope(doc.folder_id) : null
    const docClassId = doc.class_id ?? inherited?.classId ?? null
    const docGrade = doc.grade || doc.classInfo?.grade || inherited?.grade || null
    const docYear = normalizeAcademicYear(doc.academic_year)
    const docSubject = doc.classInfo?.subject ? normalizeClassSubject(doc.classInfo.subject) : null

    const matchesCat = docCategory.value === 'all' || doc.category === docCategory.value
    const matchesYear = selectedDocYear.value === 'all' || docYear === selectedDocYear.value
    const matchesClass = selectedClass.value === 'all'
      || docClassId === selectedClass.value
      || (!docClassId && activeClassObj?.grade && docGrade === activeClassObj.grade)
      || (doc.is_public && !docGrade && !docClassId)
    const folderLabel = doc.folder_id ? (folderPathMap.value.get(doc.folder_id) || '').toLowerCase() : ''
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || folderLabel.includes(q)
      || (docGrade || '').toLowerCase().includes(q)
      || docYear.toLowerCase().includes(q)
      || (docSubject ? docSubject.toLowerCase().includes(q) : false)
      || (doc.classInfo?.group_name || '').toLowerCase().includes(q)
    return matchesCat && matchesYear && matchesClass && matchesQuery
      && (selectedDocGrade.value === 'all' || selectedDocGrade.value === docGrade)
      && (selectedDocSubject.value === 'all' || selectedDocSubject.value === docSubject)
      && (!savedOnly.value || savedDocumentIds.value.includes(doc.id))
  })
})

const visibleFolderIdSet = computed(() => new Set(filteredFolders.value.map(f => f.id)))

watch([selectedDocYear, selectedClass], () => {
  if (currentFolderId.value && !visibleFolderIdSet.value.has(currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const displayedFolders = computed(() => {
  if (savedOnly.value || docCategory.value !== 'all' || selectedDocGrade.value !== 'all' || selectedDocSubject.value !== 'all')
    return []
  if (isSearchingDocs.value)
    return filteredFolders.value
  if (!currentFolderId.value)
    return filteredFolders.value.filter(f => !f.parent_id || !visibleFolderIdSet.value.has(f.parent_id))
  return filteredFolders.value.filter(f => f.parent_id === currentFolderId.value)
})

const displayedDocuments = computed(() => {
  if (isFilteredDocs.value)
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

  markLocalMutation(['approvals', 'classes'])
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
    toast.success(s('applicationSent'))
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to submit class application')
  }
  finally {
    submittingApply.value = false
  }
}

async function cancelClassRequest(req: ClassEnrollmentRequestDTO) {
  markLocalMutation(['approvals', 'classes'])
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
    toast.success(s('applicationCancelled'))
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

  markLocalMutation(['students', 'approvals'])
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
    toast.success(s('profileUpdated'))
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update profile')
  }
  finally {
    savingProfile.value = false
  }
}

const route = useRoute()
const activeTab = computed(() => studentView(route.query.tab, route.query.payway_tran))
const classroom = computed(() => activeTab.value === 'classes' && typeof route.query.class === 'string'
  ? classes.value?.find(item => item.id === route.query.class)
  : undefined)
const classroomTab = computed(() => {
  const section = route.query.section
  return section === 'notices' || section === 'documents' || section === 'schedule' || section === 'tuition' ? section : 'overview'
})
const classroomSections = ['overview', 'notices', 'documents', 'schedule', 'tuition'] as const

const clock = useState('student-school-clock', () => Date.now())
useIntervalFn(() => { clock.value = Date.now() }, 30_000, { immediateCallback: true })
const schoolNow = computed(() => cambodiaClock(new Date(clock.value)))
const scheduleDisplay = ref(route.query.view || route.query.date ? 'timetable' : 'agenda')
const overrides = computed(() => classOverrides.value?.items ?? [])
function sessionsOn(dates: string[], classId?: string) {
  const enrolled = classes.value ?? []
  return getDatedStudentSessions(classId ? enrolled.filter(item => item.id === classId) : enrolled, dates, overrides.value)
}
const schoolSessions = computed(() => getStudentSessions([], schedule.value ?? []))
const todaySessions = computed(() => sessionsOn([schoolNow.value.date]))
const upcoming = computed(() => {
  const { date, time } = schoolNow.value
  const dates = Array.from({ length: 8 }, (_, index) => offsetSchoolDate(date, index))
  return nextStudentSession(sessionsOn(dates), date, time)
})
const recentDocuments = computed(() => [...(documents.value ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3))
const importantNotices = computed(() => (announcements.value ?? []).slice(0, 2))
const classNotices = computed(() => (announcements.value ?? []).filter((notice) => {
  const targetIds = notice.target_class_ids?.length ? notice.target_class_ids : notice.class_id ? [notice.class_id] : []
  return !targetIds.length || targetIds.includes(classroom.value?.id ?? '')
}))
const readNoticeIds = useStudentDeviceIds(() => user.value?.id, 'read-notices')
const unreadCount = computed(() => (announcements.value ?? []).filter(notice => !readNoticeIds.value.includes(notice.id)).length)
const shownNotice = ref<AnnouncementDTO | null>(null)
const previewing = ref<DocumentDTO | null>(null)
const portalLoading = computed(() => loadingPortal.value && !portalMe.value)
const alerts = computed(() => [portalError, classError, scheduleError, overrideError, annError, docError, folderError, catalogError].some(error => error.value))
const refreshing = ref(false)
const docGrades = computed(() => [...new Set((documents.value ?? []).flatMap(doc => doc.grade || doc.classInfo?.grade || []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))

const docSubjects = computed(() => [...new Set((documents.value ?? []).flatMap(doc => doc.classInfo?.subject ? [normalizeClassSubject(doc.classInfo.subject)] : []))].sort())

function switchClass(event: Event) {
  const target = event.target as HTMLSelectElement
  void navigateTo(studentLink('classes', { class: target.value, section: classroomTab.value }))
}

function openNotice(notice: AnnouncementDTO) {
  readNoticeIds.value = [notice.id, ...readNoticeIds.value.filter(id => id !== notice.id)]
  shownNotice.value = notice
}

function markAllRead() {
  readNoticeIds.value = [...new Set([...(announcements.value ?? []).map(notice => notice.id), ...readNoticeIds.value])]
}

function toggleSaved(id: string) {
  savedDocumentIds.value = savedDocumentIds.value.includes(id)
    ? savedDocumentIds.value.filter(saved => saved !== id)
    : [id, ...savedDocumentIds.value]
}

async function refreshStudent() {
  if (refreshing.value)
    return
  refreshing.value = true
  try {
    await Promise.allSettled([refreshPortalMe(), refreshClasses(), refreshSchedule(), refreshClassOverrides(), refreshAnnouncements(), refreshDocuments(), refreshDocFolders(), refreshClassCatalog()])
  }
  finally {
    refreshing.value = false
  }
}

function syncRouteState() {
  const classId = typeof route.query.class === 'string' ? route.query.class : 'all'
  selectedClass.value = activeTab.value === 'documents' || classroomTab.value === 'documents' ? classId : 'all'
  currentFolderId.value = null
  docSearch.value = ''
  selectedDocGrade.value = 'all'
  selectedDocSubject.value = 'all'
  docCategory.value = 'all'
  selectedDocYear.value = 'all'
  savedOnly.value = false
  if (activeTab.value === 'schedule' && (route.query.view || route.query.date)) {
    scheduleDisplay.value = 'timetable'
  }
  const returnTran = typeof route.query.payway_tran === 'string' ? route.query.payway_tran.trim() : ''
  if (returnTran) {
    paywayReturnTranId.value = returnTran
    showPayWayDialog.value = true
  }
}

watch(() => [route.query.tab, route.query.class, route.query.section, route.query.payway_tran, route.query.view, route.query.date], syncRouteState, { immediate: true })

function switchToAgenda() {
  scheduleDisplay.value = 'agenda'
  if (route.query.view || route.query.date) {
    const nextQuery = { ...route.query }
    delete nextQuery.view
    delete nextQuery.date
    void navigateTo({ path: '/student', query: nextQuery }, { replace: true })
  }
}

function schoolDateLabel(date: string) {
  return new Intl.DateTimeFormat(locale.value === 'km' ? 'km-KH' : 'en-GB', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`))
}

async function handlePayWaySettled(payload: { receipt: ReceiptDTO | null, receiptId: string | null }) {
  showPayWayDialog.value = false
  paywayReturnTranId.value = null
  if (route.query.payway_tran) {
    void navigateTo({ path: '/student', query: { tab: 'tuition' } }, { replace: true })
  }
  invalidateFetchCache('student-me')
  invalidateFetchCache('payments-')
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

function openPayWayForMonth(month: string, remaining: number, currency: string, method: 'card' | 'khqr' = 'card') {
  paywayMonth.value = month
  paywayRemaining.value = remaining
  paywayCurrency.value = currency || 'USD'
  paywayMethod.value = method
  paywayReturnTranId.value = null
  showPayWayDialog.value = true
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
  <div class="min-w-0 space-y-6">
    <div class="flex items-start justify-between gap-2">
      <Transition name="fade-swap" mode="out-in">
        <div :key="classroom ? `class-${classroom.id}` : activeTab" class="min-w-0">
          <p v-if="activeTab === 'home'" class="mb-1 text-sm font-medium text-muted-foreground">
            {{ schoolDateLabel(schoolNow.date) }}
          </p>
          <NuxtLink v-if="classroom" :to="studentLink('classes')" class="pressable group mb-1 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary">
            <Icon name="i-lucide-chevron-left" class="size-4" /> {{ s('myClasses') }}
          </NuxtLink>
          <h1 class="break-words text-[clamp(1.45rem,4vw,2.1rem)] leading-snug font-semibold tracking-tight">
            {{ classroom ? formatClassLabel(classroom) : activeTab === 'home' && (portalMe?.student?.full_name || user?.name) ? s('greeting', { name: portalMe?.student?.full_name || user?.name || '' }) : s(activeTab) }}
          </h1>
          <p v-if="classroom" class="mt-1 text-sm text-muted-foreground">
            {{ classroom.teacher_name }}
          </p>
        </div>
      </Transition>
    </div>

    <div class="!mt-0">
      <MotionSmoothCollapse :open="Boolean(alerts)">
        <div class="pt-4">
          <Alert role="status">
            <Icon name="i-lucide-circle-alert" class="size-4" />
            <AlertDescription>{{ s('retry') }}</AlertDescription>
          </Alert>
        </div>
      </MotionSmoothCollapse>
      <MotionSmoothCollapse :open="Boolean(isStudentInactive)">
        <div class="pt-4">
          <Alert>
            <Icon name="i-lucide-circle-alert" class="size-4" />
            <AlertTitle>{{ s('inactive') }}</AlertTitle>
            <AlertDescription>{{ s('inactiveHelp') }}</AlertDescription>
          </Alert>
        </div>
      </MotionSmoothCollapse>
    </div>

    <Transition name="tab-swap" mode="out-in">
      <div :key="activeTab" class="min-w-0 space-y-5">
        <div v-if="activeTab === 'home'" class="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div class="min-w-0 space-y-5">
            <section class="motion-card relative isolate overflow-hidden rounded-2xl bg-[#263db2] p-5 text-white sm:p-6 dark:bg-[#293977]">
              <div aria-hidden="true" class="pointer-events-none absolute -end-12 -top-26 -z-10 size-72 rounded-full border-36 border-white/[0.08]" />
              <div class="flex items-start justify-between gap-4">
                <div class="min-w-0">
                  <div class="mb-3 flex items-center gap-2 text-sm font-medium text-indigo-100">
                    <Icon name="i-lucide-calendar-clock" class="size-4 shrink-0" /> {{ s('next') }}
                  </div>
                  <Skeleton v-if="loadingClasses && !classes" class="h-8 w-36 bg-white/20" />
                  <template v-else-if="upcoming?.session.classroom">
                    <h2 class="break-words text-xl leading-snug font-semibold sm:text-2xl">
                      {{ formatClassLabel(upcoming.session.classroom) }}
                    </h2>
                    <p class="mt-1 text-sm text-indigo-100">
                      {{ schoolDateLabel(upcoming.date) }} · {{ formatTime(upcoming.session.startTime) }}–{{ formatTime(upcoming.session.endTime) }}
                    </p>
                  </template>
                  <p v-else class="text-sm text-indigo-100">
                    {{ s('noUpcoming') }}
                  </p>
                </div>
                <Icon name="i-lucide-calendar-days" class="hidden size-12 shrink-0 text-indigo-200 sm:block" />
              </div>
              <NuxtLink :to="studentLink('schedule')" class="motion-pill pressable group mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-[#233da9] hover:bg-indigo-50">
                {{ s('schedule') }} <Icon name="i-lucide-arrow-right" class="motion-icon-nudge size-4" />
              </NuxtLink>
            </section>

            <section class="student-surface motion-card space-y-2 p-4 sm:p-5">
              <h2 class="font-semibold">
                {{ s('todaySchedule') }}
              </h2>
              <TransitionGroup v-if="todaySessions.length" name="list" tag="div" class="relative divide-y">
                <StudentSessionRow v-for="session in todaySessions" :key="session.id" class="motion-row" :session="session" :next="upcoming?.date === schoolNow.date && upcoming.session.id === session.id" />
              </TransitionGroup>
              <p v-else-if="!(loadingClasses && !classes)" class="text-sm text-muted-foreground">
                {{ s('noToday') }}
              </p>
              <Skeleton v-else class="h-10 w-full" />
            </section>

            <section class="space-y-2.5">
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-semibold">
                  {{ s('myClasses') }}
                </h2>
                <NuxtLink :to="studentLink('classes', isEnrolledStudent ? {} : { discover: '1' })" class="pressable group inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
                  {{ isEnrolledStudent ? s('viewAll') : s('discover') }} <Icon name="i-lucide-chevron-right" class="motion-icon-nudge size-4" />
                </NuxtLink>
              </div>
              <TransitionGroup v-if="classes?.length" name="list" tag="div" class="relative grid gap-3 sm:grid-cols-2">
                <StudentClassTile v-for="cls in classes.slice(0, 2)" :key="cls.id" :classroom="cls" enrolled class="motion-card">
                  <NuxtLink :to="studentLink('classes', { class: cls.id })" class="pressable group inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
                    {{ s('overview') }} <Icon name="i-lucide-arrow-right" class="motion-icon-nudge size-4" />
                  </NuxtLink>
                </StudentClassTile>
              </TransitionGroup>
              <p v-else-if="!loadingClasses" class="student-surface p-4 text-sm text-muted-foreground">
                {{ s('noClasses') }}
              </p>
            </section>
          </div>

          <div class="min-w-0 space-y-5">
            <section class="space-y-2">
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-semibold">
                  {{ s('notices') }}
                </h2>
                <NuxtLink :to="studentLink('notices')" class="pressable group inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
                  {{ s('viewAll') }}<Icon name="i-lucide-chevron-right" class="motion-icon-nudge size-4" />
                </NuxtLink>
              </div>
              <Skeleton v-if="loadingAnn && !announcements" class="h-24 w-full rounded-xl" />
              <StudentNoticeList v-else :notices="importantNotices" :read="readNoticeIds" class="motion-card" @open="openNotice" />
            </section>
            <NuxtLink v-if="portalMe?.currentPayment && portalMe.currentPayment.remaining > 0" :to="studentLink('tuition')" class="student-surface motion-card pressable group flex items-center gap-3 p-4 transition-colors hover:border-primary">
              <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground"><Icon name="i-lucide-wallet" class="size-5" /></span>
              <span class="min-w-0 flex-1">
                <span class="block text-xs text-muted-foreground">{{ s('outstanding') }}</span>
                <span class="block font-semibold tabular-nums">{{ formatMoney(portalMe.currentPayment.remaining, portalMe.currentPayment.currency) }}</span>
              </span>
              <Icon name="i-lucide-chevron-right" class="motion-icon-nudge size-4 shrink-0 text-muted-foreground" />
            </NuxtLink>
            <section class="space-y-2">
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-semibold">
                  {{ s('recent') }}
                </h2>
                <NuxtLink :to="studentLink('documents')" class="pressable group inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
                  {{ s('documents') }}<Icon name="i-lucide-chevron-right" class="motion-icon-nudge size-4" />
                </NuxtLink>
              </div>
              <TransitionGroup v-if="recentDocuments.length" name="list" tag="div" class="student-surface motion-card relative divide-y p-4">
                <StudentMaterialRow v-for="doc in recentDocuments" :key="doc.id" class="motion-row" :document="doc" :saved="savedDocumentIds.includes(doc.id)" @save="toggleSaved(doc.id)" @preview="previewing = doc" />
              </TransitionGroup>
              <Skeleton v-else-if="loadingDocs" class="h-20 w-full rounded-xl" />
              <p v-else class="student-surface p-4 text-sm text-muted-foreground">
                {{ s('noMaterials') }}
              </p>
            </section>
            <NuxtLink v-if="isEnrolledStudent && !isStudentInactive" :to="studentLink('classes', { discover: '1' })" class="motion-pill pressable inline-flex min-h-11 items-center gap-2 rounded-xl border bg-card px-3 text-sm font-semibold text-primary hover:bg-accent">
              <Icon name="i-lucide-circle-plus" class="size-4" /> {{ s('discover') }}
            </NuxtLink>
          </div>
        </div>

        <div v-else-if="activeTab === 'classes'" class="space-y-5">
          <template v-if="classroom">
            <label v-if="classes && classes.length > 1" class="flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
              {{ s('chooseClass') }}
              <select :value="classroom.id" class="min-h-11 min-w-0 max-w-full rounded-xl border bg-card px-3 text-foreground" @change="switchClass">
                <option v-for="cls in classes" :key="cls.id" :value="cls.id">{{ formatClassLabel(cls) }}</option>
              </select>
            </label>
            <nav class="flex flex-wrap gap-0.5 border-b pb-2" :aria-label="s('overview')">
              <NuxtLink
                v-for="section in classroomSections"
                :key="section"
                :to="studentLink('classes', { class: classroom.id, section })"
                :aria-current="classroomTab === section ? 'page' : undefined"
                class="motion-pill pressable inline-flex min-h-11 items-center rounded-lg px-2.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                :class="{ 'bg-accent font-semibold text-accent-foreground': classroomTab === section }"
              >
                {{ s(section === 'documents' ? 'materials' : section) }}
              </NuxtLink>
            </nav>
            <Transition name="fade-swap" mode="out-in">
              <div v-if="classroomTab === 'overview'" key="cls-overview" class="grid items-start gap-4 sm:grid-cols-2">
                <StudentClassTile :classroom="classroom" enrolled class="motion-card">
                  <p v-if="classroom.description" class="whitespace-pre-line break-words text-sm text-muted-foreground">
                    {{ classroom.description }}
                  </p>
                  <p v-else class="text-sm text-muted-foreground">
                    {{ s('fee', { amount: formatMoney(classroom.price, classroom.currency) }) }}
                  </p>
                </StudentClassTile>
                <StudentNoticeList :notices="classNotices.slice(0, 2)" :read="readNoticeIds" class="motion-card" @open="openNotice" />
              </div>
              <StudentNoticeList v-else-if="classroomTab === 'notices'" key="cls-notices" :notices="classNotices" :read="readNoticeIds" class="motion-card" @open="openNotice" />
              <StudentScheduleView v-else-if="classroomTab === 'schedule'" key="cls-schedule" :today="schoolNow.date" :sessions-on="dates => sessionsOn(dates, classroom?.id)" :next="upcoming" />
              <section v-else-if="classroomTab === 'tuition'" key="cls-tuition" class="student-surface motion-card space-y-3 p-5">
                <p class="text-sm text-muted-foreground">
                  {{ s('monthlyRate') }}
                </p>
                <p class="text-2xl font-semibold tabular-nums">
                  {{ formatMoney(classroom.price, classroom.currency) }}
                </p>
                <p class="text-sm text-muted-foreground">
                  {{ s('sharedInvoice') }}
                </p>
                <Button class="pressable min-h-11" as-child>
                  <NuxtLink :to="studentLink('tuition')">
                    {{ s('tuition') }}
                  </NuxtLink>
                </Button>
              </section>
            </Transition>
          </template>
          <div v-else-if="route.query.class && !loadingClasses" class="space-y-4">
            <p class="student-surface p-4 text-sm text-muted-foreground">
              {{ s('unavailable') }}
            </p>
            <Button class="pressable" as-child>
              <NuxtLink :to="studentLink('classes')">
                {{ s('myClasses') }}
              </NuxtLink>
            </Button>
          </div>
          <div v-else-if="!(route.query.class && loadingClasses)" class="space-y-5">
            <div class="flex flex-wrap gap-2">
              <Button :variant="route.query.discover ? 'ghost' : 'secondary'" class="motion-pill pressable min-h-11" as-child>
                <NuxtLink :to="studentLink('classes')" :aria-current="!route.query.discover ? 'page' : undefined">
                  {{ s('myClasses') }}
                </NuxtLink>
              </Button>
              <Button :variant="route.query.discover ? 'secondary' : 'ghost'" class="motion-pill pressable min-h-11" as-child>
                <NuxtLink :to="studentLink('classes', { discover: '1' })" :aria-current="route.query.discover ? 'page' : undefined">
                  {{ s('discover') }}
                </NuxtLink>
              </Button>
            </div>
            <template v-if="route.query.discover">
              <div class="flex flex-wrap items-center gap-3">
                <Input v-model="catalogSearch" :placeholder="s('classSearch')" :aria-label="s('classSearch')" class="h-11 sm:max-w-sm" />
                <MotionFilterPills v-if="catalogGradeOptions.length > 1" v-model="catalogGradeFilter" :options="catalogGradeOptions" button-class="min-h-11" />
              </div>
              <MotionCardSkeleton v-if="loadingCatalog && !classCatalog" :count="2" />
              <TransitionGroup v-else-if="filteredCatalogClasses.length" name="list" tag="div" class="relative grid gap-3 sm:grid-cols-2">
                <StudentClassTile v-for="cls in filteredCatalogClasses" :key="cls.id" :classroom="cls" class="motion-card">
                  <div v-if="pendingRequestByClassId.has(cls.id)" class="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="secondary">
                      {{ t('portal.pendingApproval') }}
                    </Badge>
                    <Button variant="ghost" class="pressable min-h-11 text-destructive" :disabled="cancellingRequestId === pendingRequestByClassId.get(cls.id)?.id" @click="cancelClassRequest(pendingRequestByClassId.get(cls.id)!)">
                      {{ t('common.cancel') }}
                    </Button>
                  </div>
                  <template v-else>
                    <p v-if="latestRejectedByClassId.has(cls.id)" class="mb-2 text-xs text-muted-foreground">
                      {{ s('declined') }}
                    </p>
                    <Button variant="outline" class="pressable min-h-11" :disabled="isStudentInactive" @click="openApplyDialog(cls)">
                      {{ t('portal.applyToStudy') }}
                    </Button>
                  </template>
                </StudentClassTile>
              </TransitionGroup>
              <p v-else class="student-surface p-4 text-sm text-muted-foreground">
                {{ s('noMatches') }}
              </p>
            </template>
            <MotionCardSkeleton v-else-if="loadingClasses && !classes" :count="2" />
            <TransitionGroup v-else-if="classes?.length" name="list" tag="div" class="relative grid gap-3 sm:grid-cols-2">
              <StudentClassTile v-for="cls in classes" :key="cls.id" :classroom="cls" enrolled class="motion-card">
                <NuxtLink :to="studentLink('classes', { class: cls.id })" class="pressable group inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
                  {{ s('overview') }} <Icon name="i-lucide-arrow-right" class="motion-icon-nudge size-4" />
                </NuxtLink>
              </StudentClassTile>
            </TransitionGroup>
            <div v-else class="student-surface motion-card space-y-3 p-5">
              <p class="text-sm text-muted-foreground">
                {{ s('noClasses') }}
              </p>
              <Button class="pressable" as-child>
                <NuxtLink :to="studentLink('classes', { discover: '1' })">
                  {{ s('discover') }}
                </NuxtLink>
              </Button>
            </div>
          </div>
          <Skeleton v-else class="h-24 w-full rounded-xl" />
        </div>

        <div v-else-if="activeTab === 'schedule'" class="space-y-5">
          <Skeleton v-if="loadingClasses && !classes" class="h-48 w-full rounded-xl" />
          <template v-else>
            <div class="flex gap-2">
              <Button :variant="scheduleDisplay === 'agenda' ? 'secondary' : 'ghost'" class="motion-pill pressable" :aria-pressed="scheduleDisplay === 'agenda'" @click="switchToAgenda">
                {{ s('agenda') }}
              </Button>
              <Button :variant="scheduleDisplay === 'timetable' ? 'secondary' : 'ghost'" class="motion-pill pressable" :aria-pressed="scheduleDisplay === 'timetable'" @click="scheduleDisplay = 'timetable'">
                {{ t('timetable.studentScheduleTitle') }}
              </Button>
            </div>
            <Transition name="fade-swap" mode="out-in">
              <TimetableStudentSchedule
                v-if="scheduleDisplay === 'timetable'"
                key="schedule-timetable"
                :classes="classes ?? []"
                :announcements="announcements ?? []"
                :overrides="overrides"
                @open-materials="classId => navigateTo(studentLink('classes', { class: classId, section: 'documents' }))"
              />
              <StudentScheduleView v-else key="schedule-agenda" :today="schoolNow.date" :sessions-on="sessionsOn" :school-sessions="schoolSessions" :next="upcoming" />
            </Transition>
          </template>
        </div>

        <section v-else-if="activeTab === 'notices'" class="space-y-3">
          <Transition name="fade-swap">
            <Button v-if="unreadCount" variant="outline" class="pressable min-h-11" @click="markAllRead">
              <Icon name="i-lucide-check-check" class="size-4" /> {{ s('markRead') }}
            </Button>
          </Transition>
          <Skeleton v-if="loadingAnn && !announcements" class="h-32 rounded-xl" />
          <StudentNoticeList v-else :notices="announcements ?? []" :read="readNoticeIds" class="motion-card" @open="openNotice" />
        </section>

        <section v-else-if="activeTab === 'profile'" class="student-surface motion-card space-y-5 p-5">
          <p class="text-sm text-muted-foreground">
            {{ s('profileHelp') }}
          </p>
          <Skeleton v-if="portalLoading" class="h-24 w-full" />
          <template v-else-if="portalMe?.student">
            <div class="flex items-center gap-3">
              <span class="grid size-12 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground"><Icon name="i-lucide-user-round" class="size-6" /></span>
              <div class="min-w-0">
                <h2 class="break-words font-semibold">
                  {{ portalMe.student.full_name }}
                </h2>
                <p v-if="portalMe.student.student_code" class="text-sm text-muted-foreground">
                  {{ portalMe.student.student_code }}
                </p>
              </div>
            </div>
            <dl class="grid gap-3 text-sm sm:grid-cols-2">
              <div v-if="portalMe.student.contact">
                <dt class="font-medium">
                  {{ t('students.contact') }}
                </dt><dd class="break-words text-muted-foreground">
                  {{ portalMe.student.contact }}
                </dd>
              </div>
              <div v-if="portalMe.student.parent_phone">
                <dt class="font-medium">
                  {{ t('students.parentPhone') }}
                </dt><dd class="break-words text-muted-foreground">
                  {{ portalMe.student.parent_phone }}
                </dd>
              </div>
              <div v-if="portalMe.student.gender">
                <dt class="font-medium">
                  {{ t('students.gender') }}
                </dt><dd class="break-words text-muted-foreground">
                  {{ portalMe.student.gender === 'male' ? t('students.genderMale') : portalMe.student.gender === 'female' ? t('students.genderFemale') : t('students.genderOther') }}
                </dd>
              </div>
              <div v-if="portalMe.student.address">
                <dt class="font-medium">
                  {{ t('students.address') }}
                </dt><dd class="break-words text-muted-foreground">
                  {{ portalMe.student.address }}
                </dd>
              </div>
            </dl>
            <Button v-if="!isStudentInactive" variant="outline" class="pressable min-h-11" @click="openEditProfile">
              {{ t('portal.editProfile') }}
            </Button>
          </template>
          <div class="space-y-2 border-t pt-4">
            <h2 class="font-semibold">
              {{ s('preferences') }}
            </h2>
            <LayoutHeaderControls />
          </div>
          <Button variant="outline" class="pressable min-h-11" @click="logout">
            <Icon name="i-lucide-log-out" class="size-4" /> {{ t('common.logout') }}
          </Button>
        </section>

        <section v-if="activeTab === 'documents' || (classroom && classroomTab === 'documents')" class="space-y-4">
          <h2 v-if="classroom" class="font-semibold">
            {{ s('materials') }}
          </h2>
          <Input v-model="docSearch" :placeholder="s('librarySearch')" :aria-label="s('librarySearch')" class="h-11 bg-card" />
          <div class="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-4">
            <label class="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
              {{ s('category') }}
              <select v-model="docCategory" class="min-h-11 min-w-0 rounded-xl border bg-card px-2 text-sm text-foreground">
                <option v-for="option in docCategoryOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <label v-if="docYearOptions.length > 1" class="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
              {{ s('academicYear') }}
              <select v-model="selectedDocYear" class="min-h-11 min-w-0 rounded-xl border bg-card px-2 text-sm text-foreground">
                <option v-for="option in docYearOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <label v-if="!classroom && docGrades.length" class="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
              {{ s('grade') }}
              <select v-model="selectedDocGrade" class="min-h-11 min-w-0 rounded-xl border bg-card px-2 text-sm text-foreground">
                <option value="all">{{ s('all') }}</option>
                <option v-for="grade in docGrades" :key="grade" :value="grade">{{ grade }}</option>
              </select>
            </label>
            <label v-if="!classroom && docSubjects.length" class="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
              {{ s('subject') }}
              <select v-model="selectedDocSubject" class="min-h-11 min-w-0 rounded-xl border bg-card px-2 text-sm text-foreground">
                <option value="all">{{ s('all') }}</option>
                <option v-for="subject in docSubjects" :key="subject" :value="subject">{{ subject }}</option>
              </select>
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button :variant="savedOnly ? 'secondary' : 'outline'" class="motion-pill pressable min-h-11" :aria-pressed="savedOnly" @click="savedOnly = !savedOnly">
              <Icon name="i-lucide-bookmark" class="size-4" /> {{ s('saved') }}
            </Button>
            <Button v-if="activeTab === 'documents'" variant="ghost" class="pressable min-h-11" as-child>
              <NuxtLink to="/library">
                {{ s('publicLibrary') }} <Icon name="i-lucide-arrow-up-right" class="size-4" />
              </NuxtLink>
            </Button>
          </div>
          <!-- Folder Breadcrumb Bar -->
          <Transition name="fade-swap" mode="out-in">
            <div
              v-if="currentFolder && !isFilteredDocs"
              :key="currentFolder.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2"
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <Button variant="ghost" size="sm" class="pressable min-h-9 px-2.5" @click="goBackFolder">
                  <Icon name="i-lucide-arrow-left" class="mr-1.5 size-4" />
                  {{ t('documents.back') }}
                </Button>
                <span class="text-muted-foreground">|</span>
                <button
                  type="button"
                  class="motion-pill pressable rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  @click="openFolder(null)"
                >
                  {{ t('documents.allFolders') }}
                </button>
                <template v-for="(crumb, idx) in folderBreadcrumb" :key="crumb.id">
                  <Icon name="i-lucide-chevron-right" class="size-3.5 text-muted-foreground" />
                  <button
                    type="button"
                    class="motion-pill pressable rounded px-2 py-1 text-xs font-medium"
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
          </Transition>

          <MotionCardSkeleton v-if="(loadingDocs && !documents) || (loadingFolders && !docFolders)" :count="2" />

          <div v-else-if="displayedFolders.length > 0 || groupedDocumentsByYear.length > 0" class="space-y-5">
            <!-- Folder Cards -->
            <div v-if="displayedFolders.length > 0" class="space-y-2.5">
              <div class="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Icon name="i-lucide-folder" class="size-4 text-primary" />
                <span>{{ s(isSearchingDocs ? 'matchingFolders' : currentFolder ? 'subfolders' : 'folders') }}</span>
                <span class="tabular-nums">· {{ displayedFolders.length }}</span>
              </div>

              <TransitionGroup name="list" tag="div" class="relative grid gap-3 sm:grid-cols-2">
                <button
                  v-for="folder in displayedFolders"
                  :key="folder.id"
                  type="button"
                  class="pressable group text-left"
                  @click="openFolder(folder.id)"
                >
                  <Card class="motion-card h-full transition-colors hover:border-primary/40">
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
                      <Icon name="i-lucide-chevron-right" class="motion-icon-nudge size-4 shrink-0 text-muted-foreground" />
                    </CardContent>
                  </Card>
                </button>
              </TransitionGroup>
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

              <TransitionGroup name="list" tag="div" class="student-surface motion-card relative divide-y p-4">
                <StudentMaterialRow
                  v-for="doc in group.docs"
                  :key="doc.id"
                  class="motion-row"
                  :document="doc"
                  :folder="isSearchingDocs && doc.folder_id ? folderPathMap.get(doc.folder_id) : undefined"
                  :saved="savedDocumentIds.includes(doc.id)"
                  @save="toggleSaved(doc.id)"
                  @preview="previewing = doc"
                />
              </TransitionGroup>
            </div>
          </div>

          <p v-else class="student-surface p-4 text-sm text-muted-foreground">
            {{ docSearch || docCategory !== 'all' || selectedDocYear !== 'all' || selectedDocGrade !== 'all' || selectedDocSubject !== 'all' || savedOnly ? s('noMatches') : s('noMaterials') }}
          </p>
        </section>

        <!-- TAB 3: TUITION & RECEIPTS -->
        <div v-else-if="activeTab === 'tuition'" class="space-y-5">
          <Skeleton v-if="portalLoading" class="h-48 w-full rounded-xl" />
          <Card v-else-if="portalError && !portalMe?.student" class="motion-card">
            <CardContent class="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
              <p>{{ s('retry') }}</p>
              <Button type="button" variant="outline" class="pressable min-h-11" :disabled="refreshing" @click="refreshStudent">
                <Icon name="i-lucide-refresh-cw" class="mr-2 size-4" :class="{ 'motion-safe:animate-spin': refreshing }" />
                {{ s('refresh') }}
              </Button>
            </CardContent>
          </Card>
          <Card v-else-if="!portalMe?.student || (!hasStudentClasses && !portalMe.currentPayment?.remaining && !portalMe.currentPayment?.paidAmount && !portalMe.student.is_free_tuition && portalMe.student.custom_fee_override === null)" class="motion-card">
            <CardContent class="py-10 text-center text-sm text-muted-foreground">
              {{ s('noClasses') }}
            </CardContent>
          </Card>

          <template v-else>
            <Card class="motion-card gap-3 overflow-hidden rounded-2xl border-primary/25 pt-0">
              <div v-if="portalMe.currentPayment" class="space-y-1 bg-accent px-5 py-5 text-accent-foreground sm:px-6">
                <div class="flex items-center gap-2 text-sm font-medium">
                  <Icon name="i-lucide-wallet" class="size-4" /> {{ s('outstanding') }}
                </div>
                <p class="text-3xl font-semibold tracking-tight tabular-nums">
                  {{ formatMoney(portalMe.currentPayment.remaining, portalMe.currentPayment.currency) }}
                </p>
              </div>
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
                      <span class="text-muted-foreground">{{ s('paidTotal') }}</span>
                      <span class="font-semibold">
                        {{ formatMoney(portalMe.currentPayment.paidAmount, portalMe.currentPayment.currency) }} / {{ formatMoney(portalMe.currentPayment.amount, portalMe.currentPayment.currency) }}
                      </span>
                    </div>
                    <MotionProgressBar
                      :value="portalMe.currentPayment.paidAmount"
                      :max="portalMe.currentPayment.amount"
                      :tone="portalMe.currentPayment.status === 'paid' || portalMe.currentPayment.status === 'waived' ? 'emerald' : portalMe.currentPayment.status === 'partial' ? 'amber' : 'destructive'"
                    />
                  </div>
                </template>

                <!-- Itemized Enrolled Classes -->
                <div class="space-y-1.5 border-t pt-3 text-xs">
                  <p class="font-medium text-muted-foreground">
                    {{ s('myClasses') }}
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
                  <div v-if="portalMe.student.is_free_tuition" class="flex items-center justify-between text-emerald-600">
                    <span>{{ t('students.freeTuition') }}</span>
                    <span class="font-medium capitalize">{{ t('status.waived') }}</span>
                  </div>
                </div>

                <div class="flex flex-wrap gap-2">
                  <Button
                    v-if="!isStudentInactive && portalMe.paywayEnabled && portalMe.currentPayment && portalMe.currentPayment.remaining > 0"
                    type="button"
                    size="sm"
                    class="pressable min-h-11 w-full sm:w-auto"
                    @click="openPayWayForMonth(portalMe.currentMonth, portalMe.currentPayment.remaining, portalMe.currentPayment.currency, 'card')"
                  >
                    <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
                    {{ t('portal.payByCard') }}
                    <Badge
                      v-if="portalMe.paywaySandbox"
                      variant="secondary"
                      class="ml-2 px-1.5 py-0 text-[9px] tracking-wider uppercase"
                    >
                      {{ t('portal.sandboxBadge') }}
                    </Badge>
                  </Button>
                  <Button
                    v-if="!isStudentInactive && portalMe.paymentQrUrl && portalMe.currentPayment && portalMe.currentPayment.remaining > 0"
                    type="button"
                    variant="outline"
                    size="sm"
                    class="pressable min-h-11 w-full sm:w-auto"
                    @click="showKhqrDialog = true"
                  >
                    <Icon name="i-lucide-qr-code" class="mr-2 size-4 text-primary" />
                    {{ portalMe.paywayEnabled ? t('portal.staticKhqr') : t('portal.payKhqr') }}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </template>

          <section v-if="!portalLoading && portalMe?.student" class="space-y-2">
            <h2 class="font-semibold">
              {{ s('invoices') }}
            </h2>
            <TransitionGroup v-if="portalMe.otherInvoices?.length" name="list" tag="div" class="student-surface motion-card relative divide-y px-4">
              <article v-for="invoice in portalMe.otherInvoices" :key="invoice.id" class="motion-row flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <p class="font-semibold">
                    {{ invoice.period.slice(0, 7) }}
                  </p>
                  <p v-if="invoice.due_date" class="text-xs text-muted-foreground">
                    {{ t('payments.dueDate') }} · {{ invoice.due_date }}
                  </p>
                </div>
                <Badge
                  :variant="invoice.status === 'paid' ? 'default' : invoice.status === 'waived' ? 'outline' : invoice.status === 'partial' ? 'secondary' : 'destructive'"
                  class="capitalize"
                >
                  {{ t(`status.${invoice.status}` as any) }}
                </Badge>
                <div class="flex items-center gap-3 text-end tabular-nums">
                  <div>
                    <p class="font-semibold">
                      {{ formatMoney(invoice.amount, invoice.currency) }}
                    </p>
                    <p class="text-xs text-muted-foreground">
                      {{ t('payments.remaining') }} · {{ formatMoney(invoice.status === 'waived' ? 0 : Math.max(0, invoice.amount - invoice.paid_amount), invoice.currency) }}
                    </p>
                  </div>
                  <Button
                    v-if="!isStudentInactive && portalMe.paywayEnabled && invoice.status !== 'waived' && invoice.amount - invoice.paid_amount > 0.001"
                    type="button"
                    size="sm"
                    variant="outline"
                    class="pressable shrink-0"
                    @click="openPayWayForMonth(invoice.period.slice(0, 7), Math.max(0, invoice.amount - invoice.paid_amount), invoice.currency, 'card')"
                  >
                    <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
                    {{ t('portal.payByCard') }}
                  </Button>
                </div>
              </article>
            </TransitionGroup>
            <p v-else class="student-surface p-4 text-sm text-muted-foreground">
              {{ s('noInvoices') }}
            </p>
          </section>

          <!-- Past receipts -->
          <section v-if="portalMe?.receipts && portalMe.receipts.length > 0" class="space-y-2.5">
            <h2 class="font-semibold">
              {{ t('portal.pastReceipts') }}
            </h2>
            <TransitionGroup name="list" tag="div" class="relative grid gap-2.5 sm:grid-cols-2">
              <button
                v-for="rcp in portalMe.receipts"
                :key="rcp.id"
                type="button"
                class="pressable text-left"
                @click="openReceipt(rcp)"
              >
                <Card class="motion-card transition-colors hover:border-primary/40">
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
            </TransitionGroup>
          </section>
          <section v-else-if="!portalLoading && portalMe?.student" class="space-y-2">
            <h2 class="font-semibold">
              {{ t('portal.pastReceipts') }}
            </h2>
            <p class="student-surface p-4 text-sm text-muted-foreground">
              {{ s('noReceipts') }}
            </p>
          </section>
        </div>
      </div>
    </Transition>

    <Dialog :open="Boolean(shownNotice)" @update:open="value => { if (!value) shownNotice = null }">
      <DialogContent v-if="shownNotice" class="max-h-[85svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle class="break-words">
            {{ shownNotice.title }}
          </DialogTitle>
          <DialogDescription>
            <template v-if="shownNotice.event_date && shownNotice.start_time && shownNotice.end_time">
              {{ schoolDateLabel(shownNotice.event_date) }} · {{ formatTime(shownNotice.start_time) }}–{{ formatTime(shownNotice.end_time) }}
            </template>
            <template v-else>
              {{ formatDate(shownNotice.created_at) }}
            </template>
          </DialogDescription>
        </DialogHeader>
        <div class="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">
            {{ announcementCategoryLabel(shownNotice.category) }}
          </Badge>
          <template v-if="shownNotice.targetClasses?.length">
            <Badge v-for="cls in shownNotice.targetClasses" :key="cls.id" variant="outline">
              {{ formatClassLabel(cls) }}
            </Badge>
          </template>
          <Badge v-else-if="shownNotice.classInfo" variant="outline">
            {{ formatClassLabel(shownNotice.classInfo) }}
          </Badge>
        </div>
        <p class="whitespace-pre-line break-words text-sm leading-relaxed">
          {{ shownNotice.body }}
        </p>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(previewing)" @update:open="value => { if (!value) previewing = null }">
      <DialogContent v-if="previewing" class="max-h-[90svh] max-w-[min(92vw,60rem)] overflow-y-auto sm:max-w-[min(92vw,60rem)]">
        <DialogHeader>
          <DialogTitle class="break-words">
            {{ previewing.title }}
          </DialogTitle>
          <DialogDescription>{{ s('printPreview') }}</DialogDescription>
        </DialogHeader>
        <iframe
          :src="`/api/documents/${previewing.id}/download?redirect=1&inline=1`"
          :title="previewing.title"
          class="h-[52svh] w-full rounded-xl border bg-muted"
        />
        <DialogFooter>
          <Button variant="outline" class="pressable" as-child>
            <a :href="`/api/documents/${previewing.id}/download?redirect=1&inline=1`" target="_blank" rel="noopener noreferrer">{{ s('openFile') }}</a>
          </Button>
          <Button class="pressable" as-child>
            <a :href="`/api/documents/${previewing.id}/download?redirect=1`">{{ t('common.download') }}</a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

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
          <Button type="button" variant="outline" class="pressable" @click="showKhqrDialog = false">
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
            <label for="student-apply-note" class="text-sm font-medium">{{ s('note') }}</label>
            <Input
              id="student-apply-note"
              v-model="applyNote"
              maxlength="300"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" class="pressable" :disabled="submittingApply" @click="applyingClass = null">
              {{ t('common.cancel') }}
            </Button>
            <Button type="submit" class="pressable" :disabled="submittingApply">
              {{ submittingApply ? s('sending') : t('portal.applyToStudy') }}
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
            {{ s('profileHelp') }}
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-3" @submit.prevent="saveProfile">
          <div class="space-y-1">
            <label for="student-profile-full-name" class="text-xs font-medium">{{ t('students.fullName') }}</label>
            <Input id="student-profile-full-name" v-model="profileForm.full_name" required maxlength="120" autocomplete="name" />
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1">
              <label for="student-profile-contact" class="text-xs font-medium">{{ t('students.contact') }}</label>
              <Input id="student-profile-contact" v-model="profileForm.contact" maxlength="120" placeholder="012 345 678 / @user" />
            </div>
            <div class="space-y-1">
              <label for="student-profile-parent-phone" class="text-xs font-medium">{{ t('students.parentPhone') }}</label>
              <Input id="student-profile-parent-phone" v-model="profileForm.parent_phone" maxlength="60" inputmode="tel" />
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1">
              <label for="student-profile-gender" class="text-xs font-medium">{{ t('students.gender') }}</label>
              <Select v-model="profileForm.gender">
                <SelectTrigger id="student-profile-gender">
                  <SelectValue :placeholder="t('students.gender')" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    {{ s('noValue') }}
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
              <label for="student-profile-address" class="text-xs font-medium">{{ t('students.address') }}</label>
              <Input id="student-profile-address" v-model="profileForm.address" maxlength="240" autocomplete="street-address" />
            </div>
          </div>
          <DialogFooter class="pt-2">
            <Button type="button" variant="outline" class="pressable" :disabled="savingProfile" @click="showEditProfile = false">
              {{ t('common.cancel') }}
            </Button>
            <Button type="submit" class="pressable" :disabled="savingProfile">
              {{ savingProfile ? t('common.saving') : t('common.save') }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <PaymentsPayWayCheckoutDialog
      :open="showPayWayDialog"
      :month="paywayMonth || portalMe?.currentMonth || ''"
      :class-id="portalMe?.student?.class_id || portalMe?.student?.classIds?.[0] || null"
      :remaining="paywayMonth ? paywayRemaining : (portalMe?.currentPayment?.remaining || 0)"
      :currency="paywayMonth ? paywayCurrency : (portalMe?.currentPayment?.currency || 'USD')"
      :school-name="portalMe?.schoolName || 'Class Manager'"
      :is-sandbox="Boolean(portalMe?.paywaySandbox)"
      :initial-tran-id="paywayReturnTranId"
      :initial-method="paywayMethod"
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
