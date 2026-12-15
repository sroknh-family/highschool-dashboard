import type { I18nKey } from '~/constants/i18n'

export interface NavLink {
  title: string
  labelKey?: I18nKey
  link: string
  icon?: string
  new?: boolean
  badgeKey?: 'pendingApprovals' | 'unpaidAlerts'
}

export interface NavSectionTitle {
  heading: string
}

export interface NavGroup {
  title: string
  labelKey?: I18nKey
  icon?: string
  new?: boolean
  children: NavLink[]
}

export interface NavMenu {
  heading: string
  headingKey?: I18nKey
  items: NavMenuItems
}

export declare type NavMenuItems = (NavLink | NavGroup | NavSectionTitle)[]
