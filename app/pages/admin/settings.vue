<script setup lang="ts">
import type { AppCurrency, AppLocale, PaymentMethod, SchoolSettingsDTO, SystemHealthDTO } from '#shared/types/domain'
import type { BackupVerificationResult } from '#shared/utils/backupIntegrity'
import { verifyBackupPayload } from '#shared/utils/backupIntegrity'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t, setLocale, setDisplayCurrency } = useLocale()
const { setSettings } = useSchoolSettings()
const { formatDateTime } = useFormatters()
const { status: liveStatus } = useLiveStatus()

const { data, pending, error, refresh } = useInstantFetch<SchoolSettingsDTO>('/api/settings', {
  key: 'school-settings-api',
})

useLiveTopics(['settings'], () => refresh())

const schoolName = ref('Class Manager')
const teacherName = ref('')
const academicYear = ref('2026-2027')
const defaultCurrency = ref<AppCurrency>('USD')
const exchangeRateKhr = ref<number>(4100)
const defaultLanguage = ref<AppLocale>('en')
const defaultDueDay = ref<number>(5)
const paymentMethods = ref<PaymentMethod[]>(['cash', 'bank_transfer', 'khqr'])

const saving = ref(false)
const uploadingLogo = ref(false)
const uploadingKhqr = ref(false)
const downloadingBackup = ref(false)
const verifyingBackup = ref(false)
const backupVerification = ref<(BackupVerificationResult & { filename: string }) | null>(null)
const healthData = ref<SystemHealthDTO | null>(null)
const loadingHealth = ref(false)

const hasUnsavedChanges = computed(() => {
  const s = data.value
  if (!s)
    return false
  return schoolName.value !== s.school_name
    || teacherName.value !== (s.teacher_name ?? '')
    || academicYear.value !== s.academic_year
    || defaultCurrency.value !== s.default_currency
    || Number(exchangeRateKhr.value) !== Number(s.exchange_rate_khr)
    || defaultLanguage.value !== s.default_language
    || Number(defaultDueDay.value) !== Number(s.default_due_day)
    || paymentMethods.value.slice().sort().join(',') !== [...s.payment_methods].sort().join(',')
})

const isBackupStale = computed(() => {
  const last = data.value?.last_backup_at
  if (!last)
    return true
  const diffDays = Math.floor((Date.now() - new Date(last).getTime()) / (24 * 60 * 60 * 1000))
  return diffDays > 7
})

function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (hasUnsavedChanges.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}

onMounted(() => {
  if (import.meta.client)
    window.addEventListener('beforeunload', handleBeforeUnload)
  void runHealthCheck(true)
})

onBeforeUnmount(() => {
  if (import.meta.client)
    window.removeEventListener('beforeunload', handleBeforeUnload)
})

watch(data, (val) => {
  if (!val)
    return
  setSettings(val)
  schoolName.value = val.school_name
  teacherName.value = val.teacher_name ?? ''
  academicYear.value = val.academic_year
  defaultCurrency.value = val.default_currency
  exchangeRateKhr.value = val.exchange_rate_khr
  defaultLanguage.value = val.default_language
  defaultDueDay.value = val.default_due_day
  paymentMethods.value = [...val.payment_methods]
}, { immediate: true })

function togglePaymentMethod(method: PaymentMethod) {
  if (paymentMethods.value.includes(method)) {
    if (paymentMethods.value.length === 1) {
      toast.error('At least one payment method must remain enabled')
      return
    }
    paymentMethods.value = paymentMethods.value.filter(m => m !== method)
  }
  else {
    paymentMethods.value = [...paymentMethods.value, method]
  }
}

async function saveSettings() {
  markLocalMutation()
  saving.value = true
  try {
    const updated = await $fetch<SchoolSettingsDTO>('/api/settings', {
      method: 'PATCH',
      body: {
        school_name: schoolName.value.trim() || 'Class Manager',
        teacher_name: teacherName.value.trim() || null,
        academic_year: academicYear.value.trim() || '2026-2027',
        default_currency: defaultCurrency.value,
        exchange_rate_khr: Number(exchangeRateKhr.value) || 4100,
        default_language: defaultLanguage.value,
        default_due_day: Math.min(28, Math.max(1, Math.trunc(Number(defaultDueDay.value) || 5))),
        payment_methods: paymentMethods.value,
      },
    })
    data.value = updated
    setSettings(updated)
    setLocale(updated.default_language)
    setDisplayCurrency(updated.default_currency)
    invalidateFetchCache('school-settings-api')
    notifyLiveChange(['settings'])
    toast.success('School settings saved')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save settings')
  }
  finally {
    saving.value = false
  }
}

async function handleAssetUpload(kind: 'logo' | 'khqr', event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return

  if (kind === 'logo')
    uploadingLogo.value = true
  else
    uploadingKhqr.value = true

  markLocalMutation()
  try {
    const form = new FormData()
    form.append('kind', kind)
    form.append('file', file)
    const updated = await $fetch<SchoolSettingsDTO>('/api/settings/upload', {
      method: 'POST',
      body: form,
    })
    data.value = updated
    setSettings(updated)
    invalidateFetchCache('school-settings-api')
    notifyLiveChange(['settings'])
    toast.success(kind === 'logo' ? 'School logo updated' : 'KHQR payment code updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to upload image')
  }
  finally {
    input.value = ''
    uploadingLogo.value = false
    uploadingKhqr.value = false
  }
}

async function downloadBackup() {
  downloadingBackup.value = true
  try {
    const backup = await $fetch<{
      exportedAt?: string
      manifest?: { totalRows?: number, sha256?: string }
    }>('/api/admin/backup')
    const json = JSON.stringify(backup, null, 2)
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `class-manager-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    const rows = backup.manifest?.totalRows
    const shortSha = backup.manifest?.sha256 ? backup.manifest.sha256.slice(0, 10) : ''
    toast.success(rows !== undefined ? `Backup downloaded (${rows} rows · SHA ${shortSha})` : 'Database JSON backup downloaded')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to download backup')
  }
  finally {
    downloadingBackup.value = false
  }
}

async function handleVerifyBackupFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return

  verifyingBackup.value = true
  try {
    const rawText = await file.text()
    const parsed = JSON.parse(rawText) as unknown
    const result = await verifyBackupPayload(parsed)
    backupVerification.value = { ...result, filename: file.name }
    if (result.valid)
      toast.success(`Verified ${file.name} (${result.totalRows} rows)`)
    else
      toast.error(result.errors[0] || 'Backup verification failed')
  }
  catch {
    backupVerification.value = {
      filename: file.name,
      valid: false,
      version: 0,
      exportedAt: null,
      totalRows: 0,
      tableCounts: {},
      checksumMatch: null,
      errors: ['File is not valid JSON.'],
    }
    toast.error('Backup file is not valid JSON')
  }
  finally {
    input.value = ''
    verifyingBackup.value = false
  }
}

async function runHealthCheck(silent = false) {
  loadingHealth.value = true
  try {
    healthData.value = await $fetch<SystemHealthDTO>('/api/admin/health')
    if (!silent)
      toast.success(`Health check complete (${healthData.value.overallStatus})`)
  }
  catch (err: any) {
    if (!silent)
      toast.error(err?.data?.message || 'Failed to run system health check')
  }
  finally {
    loadingHealth.value = false
  }
}

async function copySupportReport() {
  const h = healthData.value
  const lines = [
    `Class Manager Support Diagnostics`,
    `Checked At: ${h?.checkedAt || new Date().toISOString()}`,
    `Overall Status: ${h?.overallStatus || 'unknown'}`,
    `Live Sync: ${liveStatus.value}`,
    `App URL: ${h?.integrations.appUrl || (import.meta.client ? window.location.origin : '')}`,
    `Storage Bucket (documents): ${h ? (h.storage.ok ? 'OK' : `ERROR (${h.storage.errorMessage || 'unavailable'})`) : 'unchecked'}`,
    `Telegram Bot: ${h?.integrations.telegramBotConfigured ? 'Configured' : 'Not configured'}`,
    `ABA PayWay: ${h?.integrations.paywayMode || 'unknown'}`,
    `Missing Migrations: ${h?.missingMigrations.length ? h.missingMigrations.join(', ') : 'None'}`,
    `Unassigned Active Students: ${h?.integrity.unassignedActiveStudents ?? 0}`,
    `Pending/Unsettled PayWay Alerts: ${h?.integrity.stuckPayWayTransactions.length ?? 0}`,
    `Last Backup: ${h?.backup.lastBackupAt || data.value?.last_backup_at || 'Never'}`,
    `Tables: ${(h?.tables ?? []).map(tbl => `${tbl.table}:${tbl.status}(${tbl.rowCount ?? '-'})`).join(', ')}`,
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    toast.success('Support report copied to clipboard')
  }
  catch {
    toast.error('Unable to copy support report')
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      :title="t('settings.title')"
      :description="t('settings.description')"
    />

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Transition name="fade-swap" mode="out-in">
      <div v-if="pending && !data" key="loading" class="space-y-4">
        <Skeleton class="h-64 w-full rounded-xl" />
        <Skeleton class="h-44 w-full rounded-xl" />
      </div>

      <div v-else key="content" class="grid gap-6 lg:grid-cols-12">
        <!-- General & Billing Configuration -->
        <MotionReveal :delay="60" class="lg:col-span-7">
          <Card class="motion-card">
            <CardHeader>
              <CardTitle class="text-base">
                School & Billing Preferences
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form class="space-y-4" @submit.prevent="saveSettings">
                <div class="grid gap-4 sm:grid-cols-2">
                  <div class="space-y-1.5 sm:col-span-2">
                    <Label for="set-school-name">{{ t('settings.schoolName') }}</Label>
                    <Input id="set-school-name" v-model="schoolName" required />
                  </div>

                  <div class="space-y-1.5">
                    <Label for="set-teacher-name">{{ t('settings.teacherName') }}</Label>
                    <Input id="set-teacher-name" v-model="teacherName" placeholder="e.g. Teacher Sros" />
                  </div>

                  <div class="space-y-1.5">
                    <Label for="set-academic-year">{{ t('settings.academicYear') }}</Label>
                    <Input id="set-academic-year" v-model="academicYear" placeholder="2026-2027" />
                  </div>

                  <div class="space-y-1.5">
                    <Label for="set-currency">{{ t('settings.defaultCurrency') }}</Label>
                    <Select v-model="defaultCurrency">
                      <SelectTrigger id="set-currency" class="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="USD">
                          USD ($)
                        </SelectItem>
                        <SelectItem value="KHR">
                          KHR (៛)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div class="space-y-1.5">
                    <Label for="set-rate">{{ t('settings.exchangeRate') }}</Label>
                    <Input id="set-rate" v-model.number="exchangeRateKhr" type="number" min="100" step="10" required />
                  </div>

                  <div class="space-y-1.5">
                    <Label for="set-lang">{{ t('settings.defaultLanguage') }}</Label>
                    <Select v-model="defaultLanguage">
                      <SelectTrigger id="set-lang" class="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="en">
                          English
                        </SelectItem>
                        <SelectItem value="km">
                          ភាសាខ្មែរ (Khmer)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div class="space-y-1.5">
                    <Label for="set-due-day">{{ t('settings.dueDay') }}</Label>
                    <Input id="set-due-day" v-model.number="defaultDueDay" type="number" min="1" max="28" required />
                  </div>
                </div>

                <div class="space-y-2">
                  <Label>{{ t('settings.paymentMethods') }}</Label>
                  <div class="flex flex-wrap gap-2">
                    <Button
                      v-for="method in (['cash', 'bank_transfer', 'khqr', 'card'] as PaymentMethod[])"
                      :key="method"
                      type="button"
                      size="sm"
                      :variant="paymentMethods.includes(method) ? 'default' : 'outline'"
                      class="pressable motion-pill"
                      @click="togglePaymentMethod(method)"
                    >
                      <Icon v-if="paymentMethods.includes(method)" name="i-lucide-check" class="mr-1.5 size-3.5" />
                      {{ t(`method.${method}` as any) }}
                    </Button>
                  </div>
                </div>

                <div class="flex items-center justify-end gap-3 pt-2">
                  <Transition name="fade-swap" mode="out-in">
                    <Badge v-if="hasUnsavedChanges" key="unsaved" variant="outline" class="border-amber-500/50 text-amber-600">
                      Unsaved changes
                    </Badge>
                  </Transition>
                  <Button type="submit" class="pressable" :disabled="saving">
                    {{ saving ? t('common.saving') : t('common.save') }}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </MotionReveal>

        <!-- Branding & KHQR & Backup -->
        <div class="flex flex-col gap-6 lg:col-span-5">
          <MotionReveal :delay="110">
            <Card class="motion-card">
              <CardHeader>
                <CardTitle class="text-base">
                  {{ t('settings.logoUpload') }} & {{ t('settings.khqrUpload') }}
                </CardTitle>
              </CardHeader>
              <CardContent class="space-y-5">
                <div class="flex items-center justify-between gap-4 rounded-lg border p-3">
                  <div class="flex items-center gap-3">
                    <img
                      v-if="data?.logo_url"
                      :src="data.logo_url"
                      alt="School logo"
                      class="size-12 rounded-lg border object-cover"
                    >
                    <div v-else class="flex size-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon name="i-lucide-graduation-cap" class="size-6" />
                    </div>
                    <div>
                      <p class="text-sm font-medium">
                        {{ t('settings.logoUpload') }}
                      </p>
                      <p class="text-xs text-muted-foreground">
                        PNG, JPG, WEBP (max 2 MB)
                      </p>
                    </div>
                  </div>
                  <label class="cursor-pointer">
                    <Button type="button" variant="outline" size="sm" class="pressable" as-child>
                      <span>{{ uploadingLogo ? 'Uploading...' : 'Upload' }}</span>
                    </Button>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      class="hidden"
                      :disabled="uploadingLogo"
                      @change="handleAssetUpload('logo', $event)"
                    >
                  </label>
                </div>

                <div class="space-y-3 rounded-lg border p-3">
                  <div class="flex items-center justify-between gap-4">
                    <div>
                      <p class="text-sm font-medium">
                        {{ t('settings.khqrUpload') }}
                      </p>
                      <p class="text-xs text-muted-foreground">
                        Shown to students in Student Portal
                      </p>
                    </div>
                    <label class="cursor-pointer">
                      <Button type="button" variant="outline" size="sm" class="pressable" as-child>
                        <span>{{ uploadingKhqr ? 'Uploading...' : 'Upload QR' }}</span>
                      </Button>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        class="hidden"
                        :disabled="uploadingKhqr"
                        @change="handleAssetUpload('khqr', $event)"
                      >
                    </label>
                  </div>
                  <img
                    v-if="data?.payment_qr_url"
                    :src="data.payment_qr_url"
                    alt="KHQR code"
                    class="mx-auto max-h-52 rounded-lg border object-contain p-1"
                  >
                </div>
              </CardContent>
            </Card>
          </MotionReveal>

          <MotionReveal :delay="150">
            <Card class="motion-card">
              <CardHeader>
                <CardTitle class="text-base">
                  {{ t('settings.backupTitle') }}
                </CardTitle>
                <CardDescription>
                  {{ t('settings.backupDesc') }}
                </CardDescription>
              </CardHeader>
              <CardContent class="space-y-3">
                <p v-if="data?.last_backup_at" class="text-xs text-muted-foreground">
                  Last backup: {{ formatDateTime(data.last_backup_at) }}
                </p>
                <Alert v-if="isBackupStale" class="border-amber-500/40 bg-amber-500/5 py-2.5">
                  <Icon name="i-lucide-alert-triangle" class="size-4 text-amber-600" />
                  <AlertDescription class="text-xs text-muted-foreground">
                    {{ data?.last_backup_at ? 'It has been over 7 days since your last backup.' : 'No backup has been downloaded yet.' }} Download a SHA-256 verified JSON snapshot regularly.
                  </AlertDescription>
                </Alert>
                <div class="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    class="pressable flex-1"
                    :disabled="downloadingBackup"
                    @click="downloadBackup"
                  >
                    <Icon name="i-lucide-database-backup" class="mr-2 size-4" />
                    {{ downloadingBackup ? 'Preparing Backup...' : t('settings.downloadBackup') }}
                  </Button>
                  <label class="cursor-pointer">
                    <Button type="button" variant="ghost" class="pressable" :disabled="verifyingBackup" as-child>
                      <span>
                        <Icon name="i-lucide-shield-check" class="mr-1.5 size-4" />
                        {{ verifyingBackup ? 'Checking...' : 'Verify File' }}
                      </span>
                    </Button>
                    <input
                      type="file"
                      accept="application/json,.json"
                      class="hidden"
                      :disabled="verifyingBackup"
                      @change="handleVerifyBackupFile"
                    >
                  </label>
                </div>
                <Transition name="fade-swap" mode="out-in">
                  <div
                    v-if="backupVerification"
                    :key="`${backupVerification.filename}-${backupVerification.valid}`"
                    class="space-y-1 rounded-lg border p-2.5 text-xs"
                    :class="backupVerification.valid ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-destructive/40 bg-destructive/5'"
                  >
                    <p class="font-medium" :class="backupVerification.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive'">
                      {{ backupVerification.valid ? 'Verified Valid Backup' : 'Backup Verification Failed' }} · {{ backupVerification.filename }}
                    </p>
                    <p v-if="backupVerification.valid" class="text-muted-foreground tabular-nums">
                      {{ backupVerification.totalRows }} total rows across {{ Object.keys(backupVerification.tableCounts).length }} tables
                      <template v-if="backupVerification.checksumMatch === true">
                        · SHA-256 matched
                      </template>
                    </p>
                    <p v-for="errMsg in backupVerification.errors" :key="errMsg" class="text-destructive">
                      {{ errMsg }}
                    </p>
                  </div>
                </Transition>
              </CardContent>
            </Card>
          </MotionReveal>

          <MotionReveal :delay="190">
            <Card class="motion-card">
              <CardHeader class="flex flex-row items-start justify-between gap-2 pb-3">
                <div>
                  <CardTitle class="text-base">
                    System Health &amp; Diagnostics
                  </CardTitle>
                  <CardDescription>
                    Live checks for database migrations, storage, PayWay, and support troubleshooting.
                  </CardDescription>
                </div>
                <Badge
                  v-if="healthData"
                  :variant="healthData.overallStatus === 'healthy' ? 'default' : healthData.overallStatus === 'warning' ? 'secondary' : 'destructive'"
                  class="capitalize"
                >
                  {{ healthData.overallStatus }}
                </Badge>
              </CardHeader>
              <CardContent class="space-y-3 text-xs">
                <Transition name="fade-swap" mode="out-in">
                  <div v-if="healthData" :key="healthData.checkedAt" class="space-y-3">
                    <div class="grid grid-cols-2 gap-2">
                      <div class="rounded-md border p-2">
                        <p class="text-muted-foreground">
                          Storage Bucket
                        </p>
                        <p class="mt-0.5 font-medium" :class="healthData.storage.ok ? 'text-emerald-600' : 'text-destructive'">
                          {{ healthData.storage.ok ? 'Ready (documents)' : 'Error' }}
                        </p>
                      </div>
                      <div class="rounded-md border p-2">
                        <p class="text-muted-foreground">
                          ABA PayWay
                        </p>
                        <p class="mt-0.5 font-medium capitalize">
                          {{ healthData.integrations.paywayMode }}
                        </p>
                      </div>
                      <div class="rounded-md border p-2">
                        <p class="text-muted-foreground">
                          Telegram Bot
                        </p>
                        <p class="mt-0.5 font-medium">
                          {{ healthData.integrations.telegramBotConfigured ? 'Connected' : 'Not configured' }}
                        </p>
                      </div>
                      <div class="rounded-md border p-2">
                        <p class="text-muted-foreground">
                          Live Sync
                        </p>
                        <p class="mt-0.5 font-medium capitalize">
                          {{ liveStatus }}
                        </p>
                      </div>
                    </div>

                    <div v-if="healthData.missingMigrations.length > 0" class="rounded-md border border-amber-500/40 bg-amber-500/5 p-2.5 text-amber-700 dark:text-amber-400">
                      Missing SQL migration(s): {{ healthData.missingMigrations.join(', ') }}
                    </div>

                    <div v-if="healthData.integrity.stuckPayWayTransactions.length > 0" class="rounded-md border border-amber-500/40 bg-amber-500/5 p-2.5 text-amber-700 dark:text-amber-400">
                      {{ healthData.integrity.stuckPayWayTransactions.length }} PayWay transaction(s) need attention ({{ healthData.integrity.stuckPayWayTransactions.map(s => s.tranId).join(', ') }}).
                    </div>
                  </div>
                </Transition>

                <div class="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    class="pressable flex-1"
                    :disabled="loadingHealth"
                    @click="runHealthCheck(false)"
                  >
                    <Icon name="i-lucide-activity" class="mr-1.5 size-3.5" />
                    {{ loadingHealth ? 'Checking...' : 'Run Health Check' }}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    class="pressable flex-1"
                    @click="copySupportReport"
                  >
                    <Icon name="i-lucide-clipboard-copy" class="mr-1.5 size-3.5" />
                    Copy Support Report
                  </Button>
                  <Button variant="ghost" size="sm" class="pressable" as-child>
                    <NuxtLink to="/docs">
                      Docs
                    </NuxtLink>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </MotionReveal>
        </div>
      </div>
    </Transition>
  </div>
</template>
