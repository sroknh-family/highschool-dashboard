import type { InjectionKey } from 'vue'

export const studentLogout: InjectionKey<() => Promise<void>> = Symbol('student-logout')

export const STUDENT_VIEWS = ['home', 'classes', 'schedule', 'tuition', 'profile', 'documents', 'notices'] as const
export type StudentView = typeof STUDENT_VIEWS[number]

export function studentView(tab: unknown, transaction: unknown): StudentView {
  if (typeof transaction === 'string' && transaction.trim())
    return 'tuition'
  return STUDENT_VIEWS.find(view => view === tab) ?? 'home'
}

export function studentLink(tab: StudentView, query: Record<string, string> = {}) {
  return { path: '/student', query: tab === 'home' ? query : { tab, ...query } }
}
