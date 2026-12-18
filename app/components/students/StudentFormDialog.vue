<script setup lang="ts">
import type { ClassDTO, StudentDTO, StudentGender } from '#shared/types/domain'
import { calculateEffectiveTuition, sumClassesTuition } from '#shared/utils/tuition'

export interface StudentFormSubmitPayload {
  studentCode: string | null
  fullName: string
  gender: StudentGender | null
  contact: string | null
  parentPhone: string | null
  address: string | null
  enrollmentDate: string | null
  studyTime: string | null
  classId: string | null
  classIds: string[]
  customFeeOverride: number | null
  discountAmount: number
  isFreeTuition: boolean
  notes: string | null
}

const props = withDefaults(defineProps<{
  open: boolean
  student?: StudentDTO | null
  classes?: ClassDTO[]
  saving?: boolean
}>(), {
  student: null,
  classes: () => [],
  saving: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: StudentFormSubmitPayload]
}>()

const { t, displayCurrency } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatMoney, formatClassLabel } = useFormatters()

const studentCode = ref('')
const fullName = ref('')
const gender = ref<'__none__' | StudentGender>('__none__')
const contact = ref('')
const parentPhone = ref('')
const address = ref('')
const enrollmentDate = ref('')
const studyTime = ref('')
const selectedClassIds = ref<string[]>([])
const customFeeOverride = ref<string>('')
const discountAmount = ref<number>(0)
const isFreeTuition = ref(false)
const notes = ref('')

const showTuitionAdjustments = ref(false)
const showAdditionalDetails = ref(false)

const availableClasses = computed(() => {
  const enrolledSet = new Set(props.student?.classIds ?? (props.student?.class_id ? [props.student.class_id] : []))
  return (props.classes ?? []).filter(c => c.active || enrolledSet.has(c.id))
})

const selectedClasses = computed(() => {
  const chosen = new Set(selectedClassIds.value)
  return (props.classes ?? []).filter(c => chosen.has(c.id))
})

const summedSelectedClasses = computed(() =>
  sumClassesTuition(selectedClasses.value, { exchangeRateKhr: exchangeRateKhr.value }),
)
const selectedClassPriceTotal = computed(() => summedSelectedClasses.value.total)

const classCurrency = computed(() => summedSelectedClasses.value.currency.toUpperCase())
const showKhrHint = computed(() => displayCurrency.value === 'KHR' && classCurrency.value === 'USD')

const effectivePreview = computed(() => {
  const overrideVal = customFeeOverride.value.trim() !== '' ? Number(customFeeOverride.value) : null
  return calculateEffectiveTuition({
    classPrice: selectedClassPriceTotal.value,
    customFeeOverride: overrideVal !== null && Number.isFinite(overrideVal) ? overrideVal : null,
    discountAmount: Number(discountAmount.value) || 0,
    isFreeTuition: isFreeTuition.value,
  })
})

function toggleClassSelection(id: string) {
  if (selectedClassIds.value.includes(id)) {
    selectedClassIds.value = selectedClassIds.value.filter(cid => cid !== id)
  }
  else {
    selectedClassIds.value = [...selectedClassIds.value, id]
  }
}

const feeModeLabel = computed(() => {
  if (isFreeTuition.value)
    return t('status.waived')
  if (customFeeOverride.value.trim() !== '')
    return 'Custom Fee'
  if ((Number(discountAmount.value) || 0) > 0)
    return 'Discount'
  return 'Default'
})

watch([() => props.open, () => props.student], ([isOpen, st]) => {
  if (!isOpen)
    return
  studentCode.value = st?.student_code ?? ''
  fullName.value = st?.full_name ?? ''
  gender.value = st?.gender ?? '__none__'
  contact.value = st?.contact ?? ''
  parentPhone.value = st?.parent_phone ?? ''
  address.value = st?.address ?? ''
  enrollmentDate.value = st?.enrollment_date ?? new Date().toISOString().slice(0, 10)
  studyTime.value = st?.study_time ?? ''
  selectedClassIds.value = st?.classIds && st.classIds.length > 0
    ? [...st.classIds]
    : (st?.class_id ? [st.class_id] : [])
  customFeeOverride.value = st?.custom_fee_override !== null && st?.custom_fee_override !== undefined
    ? String(st.custom_fee_override)
    : ''
  discountAmount.value = st?.discount_amount ?? 0
  isFreeTuition.value = st?.is_free_tuition ?? false
  notes.value = st?.notes ?? ''

  showTuitionAdjustments.value = Boolean(
    st && (
      st.is_free_tuition
      || (st.custom_fee_override !== null && st.custom_fee_override !== undefined)
      || (st.discount_amount ?? 0) > 0
    ),
  )
  showAdditionalDetails.value = Boolean(
    st && (st.gender || st.address || st.study_time || st.notes),
  )
}, { immediate: true })

const isEditing = computed(() => Boolean(props.student))

function handleSubmit() {
  if (!fullName.value.trim())
    return
  const rawOverride = customFeeOverride.value.trim()
  const parsedOverride = rawOverride !== '' ? Number(rawOverride) : null
  emit('submit', {
    studentCode: studentCode.value.trim() || null,
    fullName: fullName.value.trim(),
    gender: gender.value === '__none__' ? null : gender.value,
    contact: contact.value.trim() || null,
    parentPhone: parentPhone.value.trim() || null,
    address: address.value.trim() || null,
    enrollmentDate: enrollmentDate.value || null,
    studyTime: studyTime.value.trim() || null,
    classId: selectedClassIds.value[0] ?? null,
    classIds: [...selectedClassIds.value],
    customFeeOverride: parsedOverride !== null && Number.isFinite(parsedOverride) && parsedOverride >= 0 ? parsedOverride : null,
    discountAmount: Math.max(0, Number(discountAmount.value) || 0),
    isFreeTuition: isFreeTuition.value,
    notes: notes.value.trim() || null,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent class="max-h-[92svh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? t('students.edit') : t('students.add') }}</DialogTitle>
        <DialogDescription>
          {{ isEditing ? 'Update student profile, class assignment, or custom tuition settings.' : 'Enter the student name and class. Extra details can be expanded below.' }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <!-- Core Info (always visible) -->
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1.5 sm:col-span-2">
            <Label for="student-form-name">{{ t('students.fullName') }}</Label>
            <Input id="student-form-name" v-model="fullName" placeholder="e.g. Sokha Dara" required />
          </div>

          <div class="space-y-1.5 sm:col-span-2">
            <div class="flex items-center justify-between">
              <Label>{{ t('nav.classes') }}</Label>
              <span v-if="selectedClassIds.length > 0" class="text-xs text-muted-foreground tabular-nums">
                {{ selectedClassIds.length }} selected
              </span>
            </div>
            <div v-if="availableClasses.length === 0" class="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
              No active classes yet.
            </div>
            <TransitionGroup v-else name="list" tag="div" class="relative max-h-44 divide-y overflow-y-auto rounded-lg border">
              <label
                v-for="cls in availableClasses"
                :key="cls.id"
                class="motion-row flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm transition-colors"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <input
                    type="checkbox"
                    :checked="selectedClassIds.includes(cls.id)"
                    class="size-4 rounded border-input accent-primary"
                    @change="toggleClassSelection(cls.id)"
                  >
                  <div class="min-w-0">
                    <p class="truncate font-medium">
                      {{ formatClassLabel(cls) }}{{ cls.active ? '' : ' [Inactive]' }}
                    </p>
                    <p class="truncate text-xs text-muted-foreground">
                      {{ cls.schedule_time }}
                    </p>
                  </div>
                </div>
                <span class="shrink-0 text-xs font-medium tabular-nums">
                  {{ formatMoney(cls.price, cls.currency) }}
                </span>
              </label>
            </TransitionGroup>
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-contact">{{ t('students.contact') }}</Label>
            <Input id="student-form-contact" v-model="contact" placeholder="Phone or @username" />
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-parent">{{ t('students.parentPhone') }}</Label>
            <Input id="student-form-parent" v-model="parentPhone" placeholder="e.g. 012 345 678" />
          </div>
        </div>

        <!-- Effective Monthly Fee Strip -->
        <div class="flex items-center justify-between gap-3 rounded-xl border bg-muted/30 px-3.5 py-2.5">
          <div class="flex items-center gap-2">
            <span class="text-xs font-medium text-muted-foreground">{{ t('students.effectiveFee') }}</span>
            <Badge variant="outline" class="text-[11px] font-normal">
              {{ selectedClasses.length > 1 ? `${selectedClasses.length} classes · ${feeModeLabel}` : feeModeLabel }}
            </Badge>
          </div>
          <span class="text-base font-bold text-primary tabular-nums">
            {{ effectivePreview.waived ? t('status.waived') : formatMoney(effectivePreview.netAmount, classCurrency) }}
          </span>
        </div>

        <!-- Collapsible: Tuition Adjustments -->
        <div class="rounded-lg border">
          <button
            type="button"
            :aria-expanded="showTuitionAdjustments"
            class="motion-row flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            @click="showTuitionAdjustments = !showTuitionAdjustments"
          >
            <span>Tuition Adjustments</span>
            <Icon
              name="i-lucide-chevron-down"
              class="size-4 transition-transform duration-200"
              :class="showTuitionAdjustments ? 'rotate-180' : ''"
            />
          </button>
          <MotionSmoothCollapse :open="showTuitionAdjustments" :inert="!showTuitionAdjustments">
            <div class="space-y-3 border-t px-3.5 py-3">
              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <Label for="student-form-override" class="text-xs">{{ t('students.customFee') }} ({{ classCurrency }})</Label>
                  <Input
                    id="student-form-override"
                    v-model="customFeeOverride"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Use class default"
                    :disabled="isFreeTuition"
                  />
                  <p v-if="showKhrHint && customFeeOverride.trim() !== ''" class="text-[11px] text-muted-foreground tabular-nums">
                    ≈ {{ formatMoney(Number(customFeeOverride) || 0, classCurrency) }}
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label for="student-form-discount" class="text-xs">{{ t('students.discount') }} ({{ classCurrency }})</Label>
                  <Input
                    id="student-form-discount"
                    v-model.number="discountAmount"
                    type="number"
                    min="0"
                    step="0.01"
                    :disabled="isFreeTuition"
                  />
                  <p v-if="showKhrHint && discountAmount > 0" class="text-[11px] text-muted-foreground tabular-nums">
                    ≈ {{ formatMoney(discountAmount, classCurrency) }}
                  </p>
                </div>
              </div>

              <label class="motion-row flex cursor-pointer items-center justify-between rounded-md border bg-muted/20 px-3 py-2 text-sm">
                <span>{{ t('students.freeTuition') }}</span>
                <input v-model="isFreeTuition" type="checkbox" class="size-4 rounded border-input accent-primary">
              </label>
            </div>
          </MotionSmoothCollapse>
        </div>

        <!-- Collapsible: Additional Details -->
        <div class="rounded-lg border">
          <button
            type="button"
            :aria-expanded="showAdditionalDetails"
            class="motion-row flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            @click="showAdditionalDetails = !showAdditionalDetails"
          >
            <span>Additional Details</span>
            <Icon
              name="i-lucide-chevron-down"
              class="size-4 transition-transform duration-200"
              :class="showAdditionalDetails ? 'rotate-180' : ''"
            />
          </button>
          <MotionSmoothCollapse :open="showAdditionalDetails" :inert="!showAdditionalDetails">
            <div class="space-y-3 border-t px-3.5 py-3">
              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <Label for="student-form-code" class="text-xs">{{ t('students.code') }}</Label>
                  <Input id="student-form-code" v-model="studentCode" placeholder="Auto (e.g. STU-2026-0001)" />
                </div>

                <div class="space-y-1.5">
                  <Label for="student-form-gender" class="text-xs">{{ t('students.gender') }}</Label>
                  <Select v-model="gender">
                    <SelectTrigger id="student-form-gender" class="w-full">
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        —
                      </SelectItem>
                      <SelectItem value="male">
                        {{ t('students.genderMale') }}
                      </SelectItem>
                      <SelectItem value="female">
                        {{ t('students.genderFemale') }}
                      </SelectItem>
                      <SelectItem value="other">
                        {{ t('students.genderOther') }}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div class="space-y-1.5">
                  <Label for="student-form-enroll" class="text-xs">{{ t('students.enrollmentDate') }}</Label>
                  <Input id="student-form-enroll" v-model="enrollmentDate" type="date" />
                </div>

                <div class="space-y-1.5">
                  <Label for="student-form-time" class="text-xs">{{ t('students.studyTime') }}</Label>
                  <Input id="student-form-time" v-model="studyTime" placeholder="e.g. 5:30 PM – 6:30 PM" />
                </div>

                <div class="space-y-1.5 sm:col-span-2">
                  <Label for="student-form-address" class="text-xs">{{ t('students.address') }}</Label>
                  <Input id="student-form-address" v-model="address" placeholder="Village, Commune, District..." />
                </div>

                <div class="space-y-1.5 sm:col-span-2">
                  <Label for="student-form-notes" class="text-xs">{{ t('students.notes') }}</Label>
                  <Textarea id="student-form-notes" v-model="notes" rows="2" placeholder="Scholarship, sibling discount, or notes..." />
                </div>
              </div>
            </div>
          </MotionSmoothCollapse>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="$emit('update:open', false)">
            {{ t('common.cancel') }}
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? t('common.saving') : (isEditing ? t('common.save') : t('students.add')) }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
