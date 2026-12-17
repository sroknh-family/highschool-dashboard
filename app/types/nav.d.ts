import type { I18nKey } from '~/constants/i18n'

export interface AdminNavItem {
  title: string
  labelKey?: I18nKey
  link: string
  icon?: string
  badgeKey?: 'pendingApprovals' | 'unpaidAlerts'
}

export type NavLink = AdminNavItem & {
  new?: boolean
}

export interface NavGroup {
  title: string
  labelKey?: I18nKey
  icon?: string
  new?: boolean
  children: NavLink[]
}

export interface AdminNavSection {
  heading: string
  headingKey?: I18nKey
  items: AdminNavItem[]
}
