<script setup lang="ts">
definePageMeta({
  layout: 'blank',
})

interface DocSection {
  id: string
  group: 'Getting Started' | 'Teacher Workspace' | 'Student Portal' | 'Payments & Exports' | 'Safety & Support'
  title: string
  route?: string
  role: 'Teacher' | 'Student' | 'Public' | 'System'
  summary: string
  steps: string[]
  notes?: string[]
}

const DOC_SECTIONS: DocSection[] = [
  {
    id: 'overview',
    group: 'Getting Started',
    title: 'Overview & Roles',
    role: 'Public',
    summary: 'Class Manager connects high school extra-classes (Grades 7–12) across a teacher dashboard (/admin), a mobile student portal (/student), and a public study library (/library).',
    steps: [
      'Teachers sign in with Telegram and manage classes, students, monthly tuition, receipts, reports, and lesson folders in /admin.',
      'Students sign in with Telegram, apply to study in classes, browse lesson folders across academic years, pay via ABA PayWay, and download receipts in /student.',
      'Anyone can open Public folders & handouts at /library without logging in.',
    ],
    notes: [
      'Every page works in English and Khmer (EN / ខ្មែរ) and supports $ USD / ៛ KHR conversion.',
    ],
  },
  {
    id: 'auth-approvals',
    group: 'Getting Started',
    title: 'Telegram Login & Approvals',
    route: '/admin/approvals',
    role: 'Teacher',
    summary: 'Telegram-only OIDC sign-in with PKCE security and explicit teacher approval before anyone can view classes or payments.',
    steps: [
      'New users tap Log in with Telegram on /login and land on the /pending waiting screen.',
      'The teacher opens /admin/approvals (or taps the inline Telegram bot button) and chooses Approve Student or Approve Admin.',
      'Teachers can link an approved login to an existing student record or generate a one-time Android App Code.',
      'Rejecting or deleting an account revokes API and WebSocket access immediately.',
    ],
  },
  {
    id: 'classes',
    group: 'Teacher Workspace',
    title: 'Classes (Grades 7–12 & Groups)',
    route: '/admin/classes',
    role: 'Teacher',
    summary: 'Organize Chemistry and Mathematic classes by Grade 7–12, optional group name, schedule time, and monthly price.',
    steps: [
      'Create a class in /admin/classes with Subject, Grade (7–12), optional Group Name, teacher, schedule time, and monthly fee.',
      'Each class card tracks active students, assigned documents, and pending student join applications.',
      'Use Archive Instead when pausing a finished class so student payment records remain intact.',
    ],
  },
  {
    id: 'students',
    group: 'Teacher Workspace',
    title: 'Students & Multi-Class Tuition',
    route: '/admin/students',
    role: 'Teacher',
    summary: 'One student can study multiple classes simultaneously, with automatic combined monthly tuition or custom overrides.',
    steps: [
      'When a student applies from /student, approve their request in /admin/approvals to enroll them cleanly.',
      'Open any student profile (/admin/students/[id]) to add or remove classes, inspect payment history, or view ABA PayWay reference codes.',
      'Set a Custom Fee Override, Monthly Discount, or Free Tuition Waiver per student at any time.',
      'Export the filtered student list as an Excel (.xlsx) sheet directly from the Students toolbar.',
    ],
  },
  {
    id: 'library-folders',
    group: 'Teacher Workspace',
    title: 'Study Library, Folders & Years',
    route: '/admin/documents',
    role: 'Teacher',
    summary: 'Store lesson handouts in nested folders grouped by Grade 7–12 and Academic Year, with optional Public Library sharing.',
    steps: [
      'Tag documents and folders with Grade (7–12), Academic Year (e.g. 2025-2026 or 2026-2027), and optional Class/Group.',
      'Students enrolled in Grade 9 can research both current-year and past-year materials for their grade.',
      'Toggle Public on any folder or document to publish it at /library with zero login required.',
      'Private files stay protected inside Supabase Storage and download only via 60-second signed links.',
    ],
  },
  {
    id: 'announcements',
    group: 'Teacher Workspace',
    title: 'Announcements & Schedule',
    route: '/admin/announcements',
    role: 'Teacher',
    summary: 'Publish pinned class notices and maintain the weekly class timetable synced live to students and the dashboard.',
    steps: [
      'Create general or class-scoped announcements with Draft / Published and Pin controls.',
      'Add weekly timetable slots (weekday, start/end time, room) that show on Today Schedule and /student.',
    ],
  },
  {
    id: 'student-portal',
    group: 'Student Portal',
    title: 'Student Portal Workflow',
    route: '/student',
    role: 'Student',
    summary: 'Mobile-first workspace where approved students join classes, open lesson folders, pay tuition online, and download receipts.',
    steps: [
      'Classes tab: View announcements, enrolled class cards, weekly schedule, and apply to study in additional classes.',
      'Documents tab: Filter by academic year, search across folders and files, and view/download PDFs.',
      'Tuition tab: Track paid vs remaining balance, pay with ABA PayWay (KHQR) or static teacher KHQR, and inspect past receipts.',
    ],
    notes: [
      'If a student is marked Inactive by the teacher, /student displays a notice banner and pauses applications and online checkout.',
    ],
  },
  {
    id: 'payments-receipts',
    group: 'Payments & Exports',
    title: 'Billing, Receipts & Printing',
    route: '/admin/payments',
    role: 'Teacher',
    summary: 'Generate monthly invoices in one click, record full or partial payments, and share numbered official receipts.',
    steps: [
      'Click Generate Monthly Invoices on /admin/payments to create bills using your school default due day.',
      'Record full or partial payments in Cash, Bank Transfer, or KHQR with automatic RCP-YYYYMM-NNNN receipt numbering.',
      'Open any receipt to Print (forced high-contrast light layout), Download PDF, Save/Share PNG image for Telegram, or Copy Text.',
    ],
  },
  {
    id: 'aba-payway',
    group: 'Payments & Exports',
    title: 'ABA PayWay (KHQR & ABA Mobile)',
    route: '/student?tab=tuition',
    role: 'Student',
    summary: 'Students pay their monthly tuition or partial amount via dynamic KHQR or ABA Mobile deeplink with server-verified settlement.',
    steps: [
      'Tapping Pay with ABA PayWay generates a dynamic QR and ABA Mobile button signed server-side with HMAC-SHA512.',
      'KHR invoices automatically convert to USD at the school exchange rate if the merchant account settles in USD.',
      'Reopening PayWay checks pending QRs with ABA first so students can never accidentally pay the same QR twice.',
      'Tuition is credited and the receipt is issued only after ABA check-transaction-2 confirms APPROVED.',
    ],
  },
  {
    id: 'reports-exports',
    group: 'Payments & Exports',
    title: 'Financial Reports, Excel & PDF',
    route: '/admin/reports',
    role: 'Teacher',
    summary: 'Daily, monthly, and yearly analytics exported as a 4-sheet Excel workbook or grapheme-safe Khmer/English PDF.',
    steps: [
      'Filter /admin/reports by date range, class, or individual student using presets (This Month, Last 3 Months, This Year).',
      'Export Excel (.xlsx): Produces 4 sheets (Summary, Payments, By Class, By Month) with freeze panes, AutoFilter, currency formats, and native Excel SUM formulas.',
      'Export PDF: Generates clean multi-page A4 reports with totals, class breakdown, and Khmer-safe text wrapping.',
    ],
  },
  {
    id: 'live-sync',
    group: 'Safety & Support',
    title: 'Real-Time Sync & Shortcuts',
    role: 'System',
    summary: 'Instant updates between teacher and student browsers plus fast keyboard shortcuts across the admin panel.',
    steps: [
      'Payments, PayWay settlements, approvals, documents, and announcements update live over WebSockets with automatic 5-second HTTP fallback polling.',
      'Press Cmd+K (or Ctrl+K) anywhere in /admin to Quick Jump to pages, student profiles, or class payments.',
      'Press G then H to jump straight to the /admin Dashboard.',
    ],
  },
  {
    id: 'safety-health',
    group: 'Safety & Support',
    title: 'Backups, Guards & System Health',
    route: '/admin/settings',
    role: 'Teacher',
    summary: 'Zero-data-loss protections, SHA-256 verified JSON backups, and built-in diagnostics for easy troubleshooting.',
    steps: [
      'Download JSON Backup in /admin/settings to export all 14 tables (with 1,000-row pagination) and a SHA-256 verification manifest.',
      'Use Verify File on /admin/settings to confirm any backup JSON file has not been altered or truncated.',
      'Run Health Check to inspect database migrations, Storage bucket health, ABA PayWay mode, and any stuck PayWay transactions.',
      'Click Copy Support Report (or Copy Diagnostic Info on an ERR- error screen) to share a secret-free diagnostic summary.',
    ],
  },
]

const GROUP_ORDER: DocSection['group'][] = [
  'Getting Started',
  'Teacher Workspace',
  'Student Portal',
  'Payments & Exports',
  'Safety & Support',
]

const TROUBLESHOOTING_ROWS = [
  {
    symptom: 'Account stays on /pending after login',
    cause: 'Account has not been approved yet',
    fix: 'Teacher opens /admin/approvals and approves as Student or Admin.',
  },
  {
    symptom: 'ABA PayWay button is hidden on /student',
    cause: 'Missing PayWay Worker secrets or $0 remaining balance',
    fix: 'Check /admin/settings -> System Health -> ABA PayWay status.',
  },
  {
    symptom: 'Health Check reports missing_migration',
    cause: 'SQL migration not yet run in Supabase',
    fix: 'Run the listed supabase/migrations/*.sql file in Supabase SQL Editor.',
  },
  {
    symptom: 'Student paid via ABA Mobile but dialog is still waiting',
    cause: 'Webhook delayed or user returned before polling completed',
    fix: 'Tap "I\'ve Paid — Verify" inside the dialog to verify with ABA directly.',
  },
  {
    symptom: '409 Conflict when clearing a payment',
    cause: 'Payment has an approved ABA PayWay verification',
    fix: 'Confirm the warning dialog (intentionally sends ?force=1) only if needed.',
  },
]

const search = ref('')
const activeId = ref(DOC_SECTIONS[0]!.id)
const { settings, loadPublicBranding } = useSchoolSettings()
const { user } = useAuth()
const colorMode = useColorMode()

onMounted(() => {
  void loadPublicBranding()
})

const filteredSections = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q)
    return DOC_SECTIONS
  return DOC_SECTIONS.filter(sec =>
    sec.title.toLowerCase().includes(q)
    || sec.summary.toLowerCase().includes(q)
    || sec.group.toLowerCase().includes(q)
    || sec.steps.some(st => st.toLowerCase().includes(q)),
  )
})

const groupedNav = computed(() =>
  GROUP_ORDER
    .map(group => ({
      group,
      items: filteredSections.value.filter(s => s.group === group),
    }))
    .filter(g => g.items.length > 0),
)

const activeSection = computed(() =>
  filteredSections.value.find(s => s.id === activeId.value)
  ?? filteredSections.value[0]
  ?? DOC_SECTIONS[0]!,
)

const activeIndex = computed(() =>
  filteredSections.value.findIndex(s => s.id === activeSection.value.id),
)
const prevSection = computed(() => activeIndex.value > 0 ? filteredSections.value[activeIndex.value - 1] : null)
const nextSection = computed(() => activeIndex.value >= 0 && activeIndex.value < filteredSections.value.length - 1 ? filteredSections.value[activeIndex.value + 1] : null)

const homeLink = computed(() => {
  if (user.value?.status === 'approved')
    return user.value.role === 'admin' ? '/admin' : '/student'
  return '/login'
})

function toggleColorMode() {
  colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
}

function selectSection(id: string) {
  activeId.value = id
  if (import.meta.client)
    window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <div class="min-h-svh flex flex-col bg-background text-foreground">
    <!-- Minimalist Nuxt Docs Top Bar -->
    <header class="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
      <div class="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <div class="flex min-w-0 items-center gap-2.5">
          <NuxtLink to="/docs" class="flex min-w-0 items-center gap-2 font-semibold">
            <img
              v-if="settings.logo_url"
              :src="settings.logo_url"
              alt="Logo"
              class="size-7 shrink-0 rounded-md border object-cover"
            >
            <Icon v-else name="i-lucide-book-open-check" class="size-5 shrink-0 text-primary" />
            <span class="truncate">{{ settings.school_name || 'Class Manager' }}</span>
          </NuxtLink>
          <Badge variant="secondary" class="hidden sm:inline-flex font-mono text-[11px]">
            Docs
          </Badge>
        </div>

        <div class="flex items-center gap-2">
          <Button variant="ghost" size="sm" class="pressable" as-child>
            <NuxtLink to="/library">
              Public Library
            </NuxtLink>
          </Button>
          <Button variant="outline" size="sm" class="pressable" as-child>
            <NuxtLink :to="homeLink">
              {{ user?.status === 'approved' ? 'Open App' : 'Sign In' }}
            </NuxtLink>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="pressable size-8"
            title="Toggle theme"
            @click="toggleColorMode"
          >
            <Icon :name="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" class="size-4" />
          </Button>
        </div>
      </div>
    </header>

    <div class="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-4 py-6 lg:grid-cols-[240px_1fr]">
      <!-- Left Docs Navigation -->
      <aside class="space-y-4">
        <Input
          v-model="search"
          placeholder="Filter docs..."
          class="h-9 text-sm"
        />

        <!-- Mobile Select Pills -->
        <TransitionGroup name="list" tag="div" class="flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
          <button
            v-for="sec in filteredSections"
            :key="sec.id"
            type="button"
            class="pressable motion-pill shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors"
            :class="activeSection.id === sec.id ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'"
            @click="selectSection(sec.id)"
          >
            {{ sec.title }}
          </button>
        </TransitionGroup>

        <!-- Desktop Sidebar Tree -->
        <TransitionGroup name="list" tag="nav" class="hidden space-y-5 lg:block">
          <div v-for="grp in groupedNav" :key="grp.group" class="space-y-1.5">
            <p class="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {{ grp.group }}
            </p>
            <TransitionGroup name="list" tag="div" class="space-y-0.5">
              <button
                v-for="sec in grp.items"
                :key="sec.id"
                type="button"
                class="pressable motion-pill flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
                :class="activeSection.id === sec.id ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
                @click="selectSection(sec.id)"
              >
                <span class="truncate">{{ sec.title }}</span>
              </button>
            </TransitionGroup>
          </div>
        </TransitionGroup>
      </aside>

      <!-- Main Documentation Article -->
      <main class="min-w-0 space-y-8 pb-10">
        <Transition name="tab-swap" mode="out-in">
          <article v-if="activeSection" :key="activeSection.id" class="space-y-6">
            <div class="space-y-2 border-b pb-4">
              <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{{ activeSection.group }}</span>
                <span>/</span>
                <Badge variant="outline" class="text-[11px]">
                  {{ activeSection.role }}
                </Badge>
                <code v-if="activeSection.route" class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                  {{ activeSection.route }}
                </code>
              </div>
              <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">
                {{ activeSection.title }}
              </h1>
              <p class="text-sm leading-relaxed text-muted-foreground sm:text-base">
                {{ activeSection.summary }}
              </p>
            </div>

            <div class="space-y-3">
              <h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
                How It Works
              </h2>
              <ol class="space-y-2.5 text-sm leading-relaxed">
                <li
                  v-for="(step, idx) in activeSection.steps"
                  :key="idx"
                  class="motion-card flex items-start gap-3 rounded-lg border bg-card p-3.5"
                >
                  <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                    {{ idx + 1 }}
                  </span>
                  <span>{{ step }}</span>
                </li>
              </ol>
            </div>

            <Alert v-if="activeSection.notes && activeSection.notes.length > 0" class="motion-card bg-muted/40">
              <Icon name="i-lucide-info" class="size-4 text-primary" />
              <AlertTitle>Good to know</AlertTitle>
              <AlertDescription class="space-y-1 text-xs text-muted-foreground">
                <p v-for="note in activeSection.notes" :key="note">
                  {{ note }}
                </p>
              </AlertDescription>
            </Alert>

            <div class="flex items-center justify-between gap-3 border-t pt-4">
              <Button
                v-if="prevSection"
                variant="outline"
                size="sm"
                class="pressable"
                @click="selectSection(prevSection.id)"
              >
                <Icon name="i-lucide-arrow-left" class="mr-1.5 size-3.5" />
                {{ prevSection.title }}
              </Button>
              <span v-else />

              <Button
                v-if="nextSection"
                variant="outline"
                size="sm"
                class="pressable"
                @click="selectSection(nextSection.id)"
              >
                {{ nextSection.title }}
                <Icon name="i-lucide-arrow-right" class="ml-1.5 size-3.5" />
              </Button>
            </div>
          </article>
        </Transition>

        <!-- Always-available Quick Troubleshooting Table -->
        <section class="space-y-3 border-t pt-6">
          <div class="space-y-1">
            <h2 class="text-base font-semibold tracking-tight">
              Quick Troubleshooting Reference
            </h2>
            <p class="text-xs text-muted-foreground">
              Most common issues and how to verify them with System Health in /admin/settings.
            </p>
          </div>
          <Card class="motion-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Symptom</TableHead>
                  <TableHead>Cause</TableHead>
                  <TableHead>Fix</TableHead>
                </TableRow>
              </TableHeader>
              <tbody>
                <TableRow v-for="row in TROUBLESHOOTING_ROWS" :key="row.symptom" class="motion-row">
                  <TableCell class="font-medium text-xs sm:text-sm">
                    {{ row.symptom }}
                  </TableCell>
                  <TableCell class="text-xs text-muted-foreground">
                    {{ row.cause }}
                  </TableCell>
                  <TableCell class="text-xs">
                    {{ row.fix }}
                  </TableCell>
                </TableRow>
              </tbody>
            </Table>
          </Card>
        </section>

        <footer class="border-t pt-4 text-center text-xs text-muted-foreground">
          © {{ new Date().getFullYear() }} Sroknh Family. All rights reserved.
        </footer>
      </main>
    </div>
  </div>
</template>
