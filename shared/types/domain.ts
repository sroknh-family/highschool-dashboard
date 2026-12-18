export type DocumentCategory = 'general' | 'notes' | 'homework' | 'exam' | 'syllabus'
export type AnnouncementCategory = 'general' | 'homework' | 'exam' | 'schedule' | 'reminder'
export type PaymentStatus = 'paid' | 'partial' | 'unpaid' | 'overdue' | 'waived'
export type PaymentMethod = 'cash' | 'bank_transfer' | 'khqr' | 'card'
export type StudentGender = 'male' | 'female' | 'other'
export type AppLocale = 'en' | 'km'
export type AppCurrency = 'USD' | 'KHR'
export type UserRole = 'admin' | 'student'
export type UserStatus = 'pending' | 'approved' | 'rejected'
export type LiveTopic
  = | 'approvals'
    | 'students'
    | 'payments'
    | 'announcements'
    | 'documents'
    | 'schedule'
    | 'classes'
    | 'settings'
    | 'timetable'

export interface LivePulseDTO {
  role: UserRole
  revisions: Partial<Record<LiveTopic, string>>
  serverTime: string
}

export type WsServerMessage
  = | { type: 'ready', role: UserRole, status: UserStatus, serverTime: string, upstreamOk?: boolean }
    | { type: 'topics', topics: LiveTopic[], ts: number }
    | { type: 'auth_changed', topics?: LiveTopic[], ts: number }
    | { type: 'pong', ts: number, upstreamOk?: boolean }

export interface LinkedUserSummary {
  id: string
  name: string | null
  username: string | null
  status: string
}

export interface ClassSummaryDTO {
  id: string
  subject: string
  grade: string | null
  group_name: string | null
  teacher_name: string
  schedule_time: string
  price: number
  currency: string
}

export interface ClassDTO extends ClassSummaryDTO {
  description: string | null
  active: boolean
  documentCount: number
  studentCount: number
  created_at: string
  updated_at: string
}

export interface StudentDTO {
  id: string
  student_code: string | null
  full_name: string
  gender: StudentGender | null
  contact: string | null
  parent_phone: string | null
  address: string | null
  enrollment_date: string | null
  study_time: string | null
  custom_fee_override: number | null
  discount_amount: number
  is_free_tuition: boolean
  notes: string | null
  effectiveMonthlyFee: number
  active: boolean
  app_user_id: string | null
  teacher_id?: string | null
  class_id: string | null
  classIds: string[]
  classInfo: ClassSummaryDTO | null
  classes: ClassSummaryDTO[]
  created_at: string
  linkedUser: LinkedUserSummary | null
}

export interface ReceiptDTO {
  id: string
  receipt_number: string
  payment_id: string
  student_id: string
  student_name_snapshot: string
  student_code_snapshot: string | null
  class_name_snapshot: string | null
  period: string
  amount_paid: number
  remaining_balance: number
  currency: string
  payment_method: PaymentMethod | string
  reference_no?: string | null
  payment_date: string
  school_name_snapshot: string
  issued_by_name: string
  note: string | null
  created_at: string
}

export interface PayWayTransactionDTO {
  id: string
  tran_id: string
  student_id: string
  teacher_id: string | null
  class_id: string | null
  billing_month: string | null
  expected_amount: number | null
  amount: number
  currency: string
  method: 'card' | 'khqr'
  provider: string
  status: string
  payer_masked: string | null
  apv: string | null
  bank_ref: string | null
  created_at: string
  paid_at: string | null
  expires_at: string
}

export interface StudentDetailDTO {
  student: StudentDTO
  payments: Array<{
    id: string
    period: string
    base_amount: number
    discount_amount: number
    adjustment_amount: number
    amount: number
    paid_amount: number
    currency: string
    status: PaymentStatus
    due_date: string | null
    payment_method: PaymentMethod
    reference_no: string | null
    payer_masked?: string | null
    paid_at: string | null
    note: string | null
    receiptId: string | null
    receiptNumber: string | null
  }>
  receipts: ReceiptDTO[]
  paywayTransactions?: PayWayTransactionDTO[]
}

export interface PaymentItemDTO {
  paymentId: string | null
  studentId: string
  studentCode: string | null
  fullName: string
  contact: string | null
  classId: string | null
  classIds: string[]
  classInfo: ClassSummaryDTO | null
  classes: ClassSummaryDTO[]
  hasLinkedUser: boolean
  baseAmount: number
  discountAmount: number
  adjustmentAmount: number
  amount: number
  paidAmount: number
  remaining: number
  currency: string
  status: PaymentStatus
  dueDate: string | null
  isOverdue: boolean
  isFreeTuition: boolean
  paymentMethod: PaymentMethod
  referenceNo: string | null
  paidAt: string | null
  note: string
  latestReceiptId: string | null
  latestReceiptNumber: string | null
}

export interface PaymentsMonthDTO {
  month: string
  period: string
  monthlyTotalExpected: number
  monthlyTotalPaid: number
  monthlyTotalRemaining: number
  paidCount: number
  partialCount: number
  unpaidCount: number
  overdueCount: number
  waivedCount: number
  items: PaymentItemDTO[]
}

export interface DocumentFolderDTO {
  id: string
  name: string
  parent_id: string | null
  grade: string | null
  academic_year: string | null
  class_id: string | null
  classInfo: ClassSummaryDTO | null
  is_public: boolean
  documentCount: number
  subfolderCount: number
  created_at: string
  updated_at: string
}

export interface DocumentDTO {
  id: string
  title: string
  description: string | null
  category: DocumentCategory
  class_id: string | null
  classInfo: ClassSummaryDTO | null
  grade: string | null
  academic_year: string | null
  folder_id: string | null
  is_public: boolean
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export interface PublicLibraryDTO {
  schoolName: string
  logoUrl: string | null
  academicYear: string
  folders: DocumentFolderDTO[]
  documents: DocumentDTO[]
}

export interface AnnouncementDTO {
  id: string
  title: string
  body: string
  category: AnnouncementCategory
  class_id: string | null
  classInfo: ClassSummaryDTO | null
  target_class_ids?: string[]
  targetClasses?: ClassSummaryDTO[]
  pinned: boolean
  published: boolean
  event_date?: string | null
  start_time?: string | null
  end_time?: string | null
  created_at: string
  updated_at?: string
}

export interface ScheduleSlotDTO {
  id: string
  weekday: number
  start_time: string
  end_time: string
  room: string | null
}

export interface AppUserDTO {
  id: string
  telegram_id: number
  name: string | null
  username: string | null
  photo_url: string | null
  role: UserRole
  status: UserStatus
  created_at: string
  last_login_at: string | null
  approved_at?: string | null
}

export interface StudentLinkOptionDTO {
  id: string
  full_name: string
  active: boolean
  app_user_id: string | null
  teacher_id?: string | null
  class_id: string | null
  classIds?: string[]
  classInfo: ClassSummaryDTO | null
  classes?: ClassSummaryDTO[]
}

export interface ApprovalsResponseDTO {
  currentUserId: string
  users: AppUserDTO[]
  students: StudentLinkOptionDTO[]
}

export interface PaymentAlertItemDTO {
  paymentId?: string | null
  studentId: string
  studentCode?: string | null
  fullName: string
  contact: string | null
  classId?: string | null
  classIds?: string[]
  classInfo: ClassSummaryDTO | null
  classes?: ClassSummaryDTO[]
  hasLinkedUser?: boolean
  currency: string
  baseAmount?: number
  discountAmount?: number
  adjustmentAmount?: number
  amount: number
  paidAmount: number
  remaining: number
  status: PaymentStatus
  dueDate?: string | null
  isOverdue?: boolean
  paymentMethod?: PaymentMethod
  referenceNo?: string | null
  note?: string
}

export interface MonthlyRevenuePointDTO {
  month: string
  label: string
  expected: number
  collected: number
}

export interface RecentPaymentActivityDTO {
  paymentId: string
  studentId: string
  studentCode: string | null
  fullName: string
  className: string | null
  period: string
  amountPaid: number
  totalFee: number
  currency: string
  status: PaymentStatus
  paymentMethod: PaymentMethod
  referenceNo?: string | null
  paidAt: string
  receiptId: string | null
  receiptNumber: string | null
}

export interface PaymentMethodBreakdownDTO {
  method: PaymentMethod
  count: number
  amount: number
}

export interface ClassPerformanceDTO {
  classId: string
  className: string
  subject: string
  grade: string | null
  groupName: string | null
  scheduleTime: string
  currency: string
  studentCount: number
  paidCount: number
  unpaidCount: number
  collected: number
  expected: number
  collectionRate: number
}

export interface GradeDistributionDTO {
  grade: string
  studentCount: number
  documentCount: number
  monthlyExpected: number
}

export interface LibraryPulseDTO {
  totalDocuments: number
  publicDocuments: number
  totalFolders: number
}

export interface AdminSummaryDTO {
  currentMonth: string
  totalStudents: number
  totalActiveStudents: number
  newRegistrationsThisMonth: number
  monthlyTotalExpected: number
  monthlyTotalPaid: number
  monthlyTotalRemaining: number
  paidCount: number
  partialCount: number
  unpaidCount: number
  overdueCount: number
  waivedCount: number
  alertCount: number
  unpaidAlerts: PaymentAlertItemDTO[]
  pendingApprovals: number
  pendingUserApprovals: number
  pendingClassRequests: number
  unassignedStudentsCount: number
  collectionRate: number
  previousMonthCollected: number
  revenueGrowthPercent: number | null
  paymentMethodBreakdown: PaymentMethodBreakdownDTO[]
  classPerformance: ClassPerformanceDTO[]
  gradeDistribution: GradeDistributionDTO[]
  weeklySchedule: ScheduleSlotDTO[]
  libraryPulse: LibraryPulseDTO
  revenueByMonth: MonthlyRevenuePointDTO[]
  recentPayments: RecentPaymentActivityDTO[]
  latestAnnouncement: {
    id: string
    title: string
    body: string
    category?: AnnouncementCategory
    pinned: boolean
    created_at: string
  } | null
}

export interface FinancialReportPaymentDTO {
  paymentId: string
  studentId: string
  studentCode: string | null
  studentName: string
  classId: string | null
  className: string | null
  period: string
  amount: number
  paidAmount: number
  remaining: number
  currency: string
  status: PaymentStatus
  paymentMethod: PaymentMethod
  referenceNo: string | null
  paidAt: string | null
  dueDate: string | null
  note: string | null
  receiptId: string | null
  receiptNumber: string | null
}

export interface FinancialReportDTO {
  from: string
  to: string
  dailyRevenue: number
  monthlyRevenue: number
  yearlyRevenue: number
  filteredRevenue: number
  totalUnpaidTuition: number
  totalOutstandingBalance: number
  unpaidInvoiceCount: number
  revenueByMonth: Array<{ month: string, label: string, collected: number, expected: number }>
  revenueByClass: Array<{ classId: string | null, className: string, collected: number, outstanding: number, count: number }>
  payments: FinancialReportPaymentDTO[]
}

export type PayWayTransactionStatus = 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired' | 'failed'

export interface PayWayCheckoutDTO {
  tranId: string
  period: string
  month: string
  invoiceAmount: number
  invoiceCurrency: string
  chargedAmount: number
  chargedCurrency: 'USD' | 'KHR'
  exchangeRateApplied: number | null
  qrString: string
  qrImage: string | null
  abapayDeeplink: string | null
  appStoreUrl: string | null
  playStoreUrl: string | null
  expiresAt: string
  status: PayWayTransactionStatus
  isSandbox: boolean
  items: Array<{ name: string, quantity: number, price: number }>
  receiptId?: string | null
  receiptNumber?: string | null
  receipt?: ReceiptDTO | null
  apv?: string | null
}

export interface PayWayStatusDTO {
  tranId: string
  status: PayWayTransactionStatus
  apv: string | null
  bankRef: string | null
  paidAt: string | null
  expiresAt: string
  invoiceAmount: number
  invoiceCurrency: string
  chargedAmount: number
  chargedCurrency: string
  payerMasked?: string | null
  method?: 'card' | 'khqr'
  receiptId: string | null
  receiptNumber: string | null
  receipt: ReceiptDTO | null
  alreadySettled?: boolean
}

export interface PayWayCardCheckoutDTO {
  paymentId: string
  tranId: string
  studentId: string
  teacherId: string | null
  classId: string | null
  billingMonth: string
  expectedAmount: number
  amount: number
  currency: 'USD'
  method: 'card'
  status: 'pending'
  isSandbox: boolean
  purchaseUrl: string
  fields: Record<string, string>
  expiresAt: string
}

export interface PayWayVerifyResultDTO {
  paymentId: string
  tranId: string
  status: PayWayTransactionStatus
  paymentStatus: PaymentStatus | null
  amount: number
  currency: string
  payerMasked: string | null
  apv: string | null
  bankRef: string | null
  paidAt: string | null
  alreadySettled: boolean
  receiptId: string | null
  receiptNumber: string | null
  receipt: ReceiptDTO | null
}

export interface StudentPortalMeDTO {
  student: StudentDTO | null
  currentMonth: string
  academicYear: string
  currentPayment: {
    paymentId: string | null
    period: string
    amount: number
    paidAmount: number
    remaining: number
    currency: string
    status: PaymentStatus
    dueDate: string | null
    paidAt: string | null
  } | null
  receipts: ReceiptDTO[]
  otherInvoices?: Pick<StudentDetailDTO['payments'][number], 'id' | 'period' | 'amount' | 'paid_amount' | 'currency' | 'status' | 'due_date'>[]
  paymentQrUrl: string | null
  schoolName: string
  paywayEnabled?: boolean
  paywaySandbox?: boolean
}

export interface SchoolSettingsDTO {
  id: 'default'
  school_name: string
  teacher_name: string | null
  logo_storage_path: string | null
  logo_url: string | null
  payment_qr_path: string | null
  payment_qr_url: string | null
  default_currency: AppCurrency
  exchange_rate_khr: number
  default_language: AppLocale
  default_due_day: number
  payment_methods: PaymentMethod[]
  academic_year: string
  last_backup_at: string | null
  updated_at: string
}

export interface PublicSchoolBrandingDTO {
  school_name: string
  default_language: AppLocale
  logo_url: string | null
}

export type ClassEnrollmentRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export interface ClassEnrollmentRequestDTO {
  id: string
  app_user_id: string
  student_id: string | null
  class_id: string
  status: ClassEnrollmentRequestStatus
  note: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
  classInfo: ClassSummaryDTO | null
  currentClassInfo: ClassSummaryDTO | null
  currentClasses: ClassSummaryDTO[]
  studentName: string | null
  studentCode: string | null
  telegramUsername: string | null
  telegramName: string | null
}

export interface StudentClassCatalogDTO {
  availableClasses: ClassDTO[]
  requests: ClassEnrollmentRequestDTO[]
}

export type HealthTableStatus = 'ok' | 'missing_migration' | 'error'

export interface SystemHealthTableCheckDTO {
  table: string
  status: HealthTableStatus
  rowCount: number | null
  migrationHint: string | null
  errorMessage?: string | null
}

export interface SystemHealthDTO {
  checkedAt: string
  overallStatus: 'healthy' | 'warning' | 'degraded'
  tables: SystemHealthTableCheckDTO[]
  missingMigrations: string[]
  storage: {
    bucket: string
    ok: boolean
    errorMessage?: string | null
  }
  integrations: {
    telegramBotConfigured: boolean
    paywayConfigured: boolean
    paywayMode: 'sandbox' | 'live' | 'disabled'
    appUrl: string
  }
  integrity: {
    unassignedActiveStudents: number
    stuckPayWayTransactions: Array<{
      tranId: string
      status: string
      createdAt: string
      expiresAt: string
    }>
  }
  backup: {
    lastBackupAt: string | null
    daysSinceBackup: number | null
  }
}

export type TimetableColor = 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'slate'

export interface TimetableEventDTO {
  id: string
  teacher_id: string
  title: string
  note: string | null
  color: TimetableColor
  start_time: string
  end_time: string
  event_date: string | null
  repeat_days: number[] | null
  created_at: string
  updated_at: string
}

export interface TimetableListResponseDTO {
  items: TimetableEventDTO[]
  migrationMissing?: boolean
}

export type ClassOverrideStatus = 'cancelled' | 'rescheduled'

export interface ClassSessionOverrideDTO {
  id: string
  class_id: string
  classInfo?: ClassSummaryDTO | null
  original_date: string
  status: ClassOverrideStatus
  reason: string | null
  makeup_date: string | null
  makeup_start_time: string | null
  makeup_end_time: string | null
  created_at: string
  updated_at: string
}

export interface ClassOverridesResponseDTO {
  items: ClassSessionOverrideDTO[]
  migrationMissing?: boolean
}

export interface TimetableOccurrence {
  id: string
  kind: 'class' | 'custom' | 'announcement' | 'makeup'
  sourceId: string
  title: string
  subtitle: string | null
  note: string | null
  color: TimetableColor
  date: string
  startTime: string
  endTime: string
  locked: boolean
  hasConflict: boolean
  isRecurring: boolean
  repeatDays?: number[] | null
  grade?: string | null
  subject?: string | null
  unpaidCount?: number
  studentCount?: number
  teacherName?: string | null
  scheduleText?: string | null
  cancelled?: boolean
  overrideStatus?: ClassOverrideStatus | null
  override?: ClassSessionOverrideDTO | null
  announcement?: AnnouncementDTO | null
  audienceLabel?: string | null
  originalDate?: string | null
  classItem?: ClassDTO
  customEvent?: TimetableEventDTO
}
