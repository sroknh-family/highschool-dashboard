export type DocumentCategory = 'general' | 'notes' | 'homework' | 'exam' | 'syllabus'
export type AnnouncementCategory = 'general' | 'homework' | 'exam' | 'schedule' | 'reminder'
export type AttendanceStatus = 'present' | 'absent' | 'late'
export type PaymentStatus = 'paid' | 'unpaid'
export type UserRole = 'admin' | 'student'
export type UserStatus = 'pending' | 'approved' | 'rejected'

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
  created_at: string
  linkedUser: LinkedUserSummary | null
}

export interface StudentDetailDTO {
  student: StudentDTO
  attendanceHistory: Array<{
    id: string
    status: string
    sessionDate: string
    topic: string
  }>
  payments: Array<{
    id: string
    period: string
    amount: number
    currency: string
    status: string
    paid_at: string | null
    note: string | null
  }>
}

export interface AttendanceRecordDTO {
  studentId: string
  fullName: string
  active: boolean
  status: AttendanceStatus
}

export interface AttendanceSessionDTO {
  sessionDate: string
  sessionId: string | null
  topic: string
  saved: boolean
  records: AttendanceRecordDTO[]
}

export interface PaymentItemDTO {
  paymentId: string | null
  studentId: string
  fullName: string
  amount: number
  currency: string
  status: PaymentStatus
  paidAt: string | null
  note: string
}

export interface PaymentsMonthDTO {
  month: string
  period: string
  monthlyTotalPaid: number
  items: PaymentItemDTO[]
}

export interface DocumentDTO {
  id: string
  title: string
  description: string | null
  category: DocumentCategory
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export interface AnnouncementDTO {
  id: string
  title: string
  body: string
  category: AnnouncementCategory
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
}

export interface ApprovalsResponseDTO {
  currentUserId: string
  users: AppUserDTO[]
  students: StudentLinkOptionDTO[]
}

export interface AdminSummaryDTO {
  todayDate: string
  hasSessionToday: boolean
  presentCount: number
  lateCount: number
  absentCount: number
  totalActiveStudents: number
  unpaidCount: number
  unpaidMonth: string
  monthlyTotalPaid: number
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
