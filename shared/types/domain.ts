export type DocumentCategory = 'general' | 'notes' | 'homework' | 'exam' | 'syllabus'
export type AnnouncementCategory = 'general' | 'homework' | 'exam' | 'schedule' | 'reminder'
export type PaymentStatus = 'paid' | 'partial' | 'unpaid'
export type UserRole = 'admin' | 'student'
export type UserStatus = 'pending' | 'approved' | 'rejected'
export type LiveTopic = 'approvals' | 'students' | 'payments' | 'announcements' | 'documents' | 'schedule' | 'classes'

export interface LivePulseDTO {
  role: UserRole
  revisions: Partial<Record<LiveTopic, string>>
  serverTime: string
}

export type WsServerMessage
  = | { type: 'ready', role: UserRole, status: UserStatus, serverTime: string }
    | { type: 'topics', topics: LiveTopic[], ts: number }
    | { type: 'auth_changed', topics?: LiveTopic[], ts: number }
    | { type: 'pong', ts: number }

export interface LinkedUserSummary {
  id: string
  name: string | null
  username: string | null
  status: string
}

export interface StudentDTO {
  id: string
  full_name: string
  contact: string | null
  active: boolean
  app_user_id: string | null
  class_id: string | null
  classInfo: ClassSummaryDTO | null
  created_at: string
  linkedUser: LinkedUserSummary | null
}

export interface StudentDetailDTO {
  student: StudentDTO
  payments: Array<{
    id: string
    period: string
    amount: number
    paid_amount: number
    currency: string
    status: PaymentStatus
    paid_at: string | null
    note: string | null
  }>
}

export interface PaymentItemDTO {
  paymentId: string | null
  studentId: string
  fullName: string
  contact: string | null
  classId: string | null
  classInfo: ClassSummaryDTO | null
  hasLinkedUser: boolean
  amount: number
  paidAmount: number
  remaining: number
  currency: string
  status: PaymentStatus
  paidAt: string | null
  note: string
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
  items: PaymentItemDTO[]
}

export interface ClassSummaryDTO {
  id: string
  subject: string
  grade: string | null
  teacher_name: string
  schedule_time: string
  price: number
  currency: string
}

export interface ClassDTO extends ClassSummaryDTO {
  description: string | null
  active: boolean
  documentCount: number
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
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export interface AnnouncementDTO {
  id: string
  title: string
  body: string
  category: AnnouncementCategory
  class_id: string | null
  classInfo: ClassSummaryDTO | null
  pinned: boolean
  published: boolean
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
  class_id: string | null
  classInfo: ClassSummaryDTO | null
}

export interface ApprovalsResponseDTO {
  currentUserId: string
  users: AppUserDTO[]
  students: StudentLinkOptionDTO[]
}

export interface PaymentAlertItemDTO {
  studentId: string
  fullName: string
  contact: string | null
  classInfo: ClassSummaryDTO | null
  currency: string
  amount: number
  paidAmount: number
  remaining: number
  status: PaymentStatus
}

export interface AdminSummaryDTO {
  currentMonth: string
  totalActiveStudents: number
  monthlyTotalExpected: number
  monthlyTotalPaid: number
  monthlyTotalRemaining: number
  paidCount: number
  partialCount: number
  unpaidCount: number
  alertCount: number
  unpaidAlerts: PaymentAlertItemDTO[]
  pendingApprovals: number
  latestAnnouncement: {
    id: string
    title: string
    body: string
    category?: AnnouncementCategory
    pinned: boolean
    created_at: string
  } | null
}
