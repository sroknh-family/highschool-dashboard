<script setup lang="ts">
import type { AppCurrency, AppLocale, PaymentMethod, SchoolSettingsDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t, setLocale, setDisplayCurrency } = useLocale()
const { setSettings } = useSchoolSettings()
const { formatDateTime } = useFormatters()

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
    const backup = await $fetch<Record<string, any>>('/api/admin/backup')
    const json = JSON.stringify(backup, null, 2)
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `class-manager-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.success('Database JSON backup downloaded')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to download backup')
  }
  finally {
    downloadingBackup.value = false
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

    <div v-if="pending && !data" class="space-y-4">
      <Skeleton class="h-64 w-full" />
      <Skeleton class="h-44 w-full" />
    </div>

    <div v-else class="grid gap-6 lg:grid-cols-12">
      <!-- General & Billing Configuration -->
      <Card class="motion-card lg:col-span-7">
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
                  v-for="method in (['cash', 'bank_transfer', 'khqr'] as PaymentMethod[])"
                  :key="method"
                  type="button"
                  size="sm"
                  :variant="paymentMethods.includes(method) ? 'default' : 'outline'"
                  class="pressable"
                  @click="togglePaymentMethod(method)"
                >
                  <Icon v-if="paymentMethods.includes(method)" name="i-lucide-check" class="mr-1.5 size-3.5" />
                  {{ t(`method.${method}` as any) }}
                </Button>
              </div>
            </div>

            <div class="flex justify-end pt-2">
              <Button type="submit" class="pressable" :disabled="saving">
                {{ saving ? t('common.saving') : t('common.save') }}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <!-- Branding & KHQR & Backup -->
      <div class="flex flex-col gap-6 lg:col-span-5">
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
                <Button type="button" variant="outline" size="sm" as-child>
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
                  <Button type="button" variant="outline" size="sm" as-child>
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
            <Button
              type="button"
              variant="outline"
              class="pressable w-full"
              :disabled="downloadingBackup"
              @click="downloadBackup"
            >
              <Icon name="i-lucide-database-backup" class="mr-2 size-4" />
              {{ downloadingBackup ? 'Preparing Backup...' : t('settings.downloadBackup') }}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  </div>
</template>
