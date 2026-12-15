export const CLASS_SUBJECTS = [
  { value: 'Chemistry', label: 'Chemistry' },
  { value: 'Mathematic', label: 'Mathematic' },
] as const

export const CLASS_GRADES = [
  { value: 'Grade 7', label: 'Grade 7' },
  { value: 'Grade 8', label: 'Grade 8' },
  { value: 'Grade 9', label: 'Grade 9' },
  { value: 'Grade 10', label: 'Grade 10' },
  { value: 'Grade 11', label: 'Grade 11' },
  { value: 'Grade 12', label: 'Grade 12' },
] as const

export type ClassSubject = (typeof CLASS_SUBJECTS)[number]['value']
export type ClassGrade = (typeof CLASS_GRADES)[number]['value']

export function normalizeClassSubject(raw: string | null | undefined): string {
  const trimmed = String(raw || '').trim()
  const lower = trimmed.toLowerCase()
  if (lower === 'chemistry')
    return 'Chemistry'
  if (lower === 'mathematic' || lower === 'mathematics' || lower === 'math')
    return 'Mathematic'
  return trimmed
}

export function normalizeAcademicYear(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/[/–—]/g, '-')
    .replace(/\s*-\s*/g, '-')
}

export function getAcademicYearOptions(
  activeYear?: string | null,
  extraYears: Array<string | null | undefined> = [],
): string[] {
  const normalizedActive = normalizeAcademicYear(activeYear)
  const yearMatch = normalizedActive.match(/^(\d{4})/)
  const baseStart = yearMatch ? Number(yearMatch[1]) : new Date().getUTCFullYear()

  const set = new Set<string>()
  for (let start = baseStart + 1; start >= baseStart - 5; start--) {
    set.add(`${start}-${start + 1}`)
  }

  if (normalizedActive)
    set.add(normalizedActive)

  for (const extra of extraYears) {
    const clean = normalizeAcademicYear(extra)
    if (clean)
      set.add(clean)
  }

  return [...set].sort((a, b) => b.localeCompare(a))
}

export function formatClassDisplayName(
  cls: {
    subject: string
    grade?: string | null
    group_name?: string | null
  } | null | undefined,
): string {
  if (!cls)
    return ''
  return [cls.subject, cls.grade, cls.group_name].filter(Boolean).join(' · ')
}

export const DOCUMENT_CATEGORIES = [
  { value: 'general', label: 'General', icon: 'i-lucide-folder' },
  { value: 'notes', label: 'Lesson Notes', icon: 'i-lucide-book-open' },
  { value: 'homework', label: 'Homework', icon: 'i-lucide-pencil' },
  { value: 'exam', label: 'Exam Prep', icon: 'i-lucide-file-check' },
  { value: 'syllabus', label: 'Syllabus', icon: 'i-lucide-list-checks' },
] as const

export const ANNOUNCEMENT_CATEGORIES = [
  { value: 'general', label: 'General' },
  { value: 'homework', label: 'Homework' },
  { value: 'exam', label: 'Exam' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'reminder', label: 'Reminder' },
] as const

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024 // 20 MB

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

export const DOCUMENT_EXTENSION_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

export const DOCUMENT_ACCEPT_ATTR = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv'
