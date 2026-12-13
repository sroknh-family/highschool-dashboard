import type { NavMenu, NavMenuItems } from '~/types/nav'

export const navMenu: NavMenu[] = [
  {
    heading: 'Overview',
    headingKey: 'nav.overview',
    items: [
      {
        title: 'Dashboard',
        labelKey: 'nav.dashboard',
        icon: 'i-lucide-layout-dashboard',
        link: '/admin',
      },
    ],
  },
  {
    heading: 'Management',
    headingKey: 'nav.management',
    items: [
      {
        title: 'Approvals',
        labelKey: 'nav.approvals',
        icon: 'i-lucide-user-check',
        link: '/admin/approvals',
        badgeKey: 'pendingApprovals',
      },
      {
        title: 'Students',
        labelKey: 'nav.students',
        icon: 'i-lucide-users',
        link: '/admin/students',
      },
      {
        title: 'Classes',
        labelKey: 'nav.classes',
        icon: 'i-lucide-book-open',
        link: '/admin/classes',
      },
      {
        title: 'Attendance',
        labelKey: 'nav.attendance',
        icon: 'i-lucide-calendar-check-2',
        link: '/admin/attendance',
      },
    ],
  },
  {
    heading: 'Finance',
    headingKey: 'nav.finance',
    items: [
      {
        title: 'Payments & Invoices',
        labelKey: 'nav.payments',
        icon: 'i-lucide-credit-card',
        link: '/admin/payments',
      },
      {
        title: 'Financial Reports',
        labelKey: 'nav.reports',
        icon: 'i-lucide-bar-chart-3',
        link: '/admin/reports',
      },
    ],
  },
  {
    heading: 'Resources',
    headingKey: 'nav.resources',
    items: [
      {
        title: 'Documents',
        labelKey: 'nav.documents',
        icon: 'i-lucide-file-text',
        link: '/admin/documents',
      },
      {
        title: 'Announcements',
        labelKey: 'nav.announcements',
        icon: 'i-lucide-megaphone',
        link: '/admin/announcements',
      },
    ],
  },
  {
    heading: 'System',
    headingKey: 'nav.system',
    items: [
      {
        title: 'Settings',
        labelKey: 'nav.settings',
        icon: 'i-lucide-settings',
        link: '/admin/settings',
      },
    ],
  },
]

export const navMenuBottom: NavMenuItems = []
