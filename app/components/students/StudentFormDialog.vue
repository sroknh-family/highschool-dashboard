<script setup lang="ts">
import type { ClassDTO, StudentDTO, StudentGender } from '#shared/types/domain'
import { calculateEffectiveTuition } from '#shared/utils/tuition'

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

const { t } = useLocale()
const { formatPrice, formatMoney, formatClassLabel } = useFormatters()

const studentCode = ref('')
const fullName = ref('')
const gender = ref<'__none__' | StudentGender>('__none__')
const contact = ref('')
const parentPhone = ref('')
const address = ref('')
const enrollmentDate = ref('')
const studyTime = ref('')
const classId = ref('__none__')
const customFeeOverride = ref<string>('')
const discountAmount = ref<number>(0)
const isFreeTuition = ref(false)
const notes = ref('')

const availableClasses = computed(() => {
  const currentId = props.student?.class_id
  return (props.classes ?? []).filter(c => c.active || c.id === currentId)
})

const selectedClass = computed(() => {
  if (classId.value === '__none__')
    return null
  return (props.classes ?? []).find(c => c.id === classId.value) ?? null
})

const effectivePreview = computed(() => {
  const overrideVal = customFeeOverride.value.trim() !== '' ? Number(customFeeOverride.value) : null
  return calculateEffectiveTuition({
    classPrice: selectedClass.value?.price ?? 0,
    customFeeOverride: overrideVal !== null && Number.isFinite(overrideVal) ? overrideVal : null,
    discountAmount: Number(discountAmount.value) || 0,
    isFreeTuition: isFreeTuition.value,
  })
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
  classId.value = st?.class_id ?? '__none__'
  customFeeOverride.value = st?.custom_fee_override !== null && st?.custom_fee_override !== undefined
    ? String(st.custom_fee_override)
    : ''
  discountAmount.value = st?.discount_amount ?? 0
  isFreeTuition.value = st?.is_free_tuition ?? false
  notes.value = st?.notes ?? ''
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
    classId: classId.value === '__none__' ? null : classId.value,
    customFeeOverride: parsedOverride !== null && Number.isFinite(parsedOverride) && parsedOverride >= 0 ? parsedOverride : null,
    discountAmount: Math.max(0, Number(discountAmount.value) || 0),
    isFreeTuition: isFreeTuition.value,
    notes: notes.value.trim() || null,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent class="max-h-[92svh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? t('students.edit') : t('students.add') }}</DialogTitle>
        <DialogDescription>
          {{ isEditing ? 'Update student profile, class assignment, or custom tuition settings.' : 'Student ID is auto-generated if left blank.' }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1.5">
            <Label for="student-form-name">{{ t('students.fullName') }}</Label>
            <Input id="student-form-name" v-model="fullName" placeholder="e.g. Sokha Dara" required />
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-code">{{ t('students.code') }}</Label>
            <Input id="student-form-code" v-model="studentCode" placeholder="Auto (e.g. STU-2026-0001)" />
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-gender">{{ t('students.gender') }}</Label>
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
            <Label for="student-form-enroll">{{ t('students.enrollmentDate') }}</Label>
            <Input id="student-form-enroll" v-model="enrollmentDate" type="date" />
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-contact">{{ t('students.contact') }}</Label>
            <Input id="student-form-contact" v-model="contact" placeholder="Phone or @username" />
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-parent">{{ t('students.parentPhone') }}</Label>
            <Input id="student-form-parent" v-model="parentPhone" placeholder="e.g. 012 345 678" />
          </div>

          <div class="space-y-1.5 sm:col-span-2">
            <Label for="student-form-address">{{ t('students.address') }}</Label>
            <Input id="student-form-address" v-model="address" placeholder="Village, Commune, District..." />
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-class">{{ t('nav.classes') }}</Label>
            <Select v-model="classId">
              <SelectTrigger id="student-form-class" class="w-full">
                <SelectValue :placeholder="t('common.noClass')" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  {{ t('common.noClass') }}
                </SelectItem>
                <SelectItem
                  v-for="cls in availableClasses"
                  :key="cls.id"
                  :value="cls.id"
                >
                  {{ formatClassLabel(cls) }} · {{ formatPrice(cls.price, cls.currency) }} ({{ cls.schedule_time }}){{ cls.active ? '' : ' [Inactive]' }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div class="space-y-1.5">
            <Label for="student-form-time">{{ t('students.studyTime') }}</Label>
            <Input id="student-form-time" v-model="studyTime" placeholder="e.g. 5:30 PM – 6:30 PM" />
          </div>
        </div>

        <div class="space-y-3 rounded-lg border bg-muted/30 p-3.5">
          <div class="flex items-center justify-between text-xs font-medium">
            <span>{{ t('students.effectiveFee') }}</span>
            <Badge variant="secondary" class="text-sm font-bold tabular-nums">
              {{ effectivePreview.waived ? t('status.waived') : formatMoney(effectivePreview.netAmount, selectedClass?.currency || 'USD') }}
            </Badge>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <Label for="student-form-override">{{ t('students.customFee') }}</Label>
              <Input
                id="student-form-override"
                v-model="customFeeOverride"
                type="number"
                min="0"
                step="0.01"
                placeholder="Use class default"
                :disabled="isFreeTuition"
              />
            </div>

            <div class="space-y-1.5">
              <Label for="student-form-discount">{{ t('students.discount') }}</Label>
              <Input
                id="student-form-discount"
                v-model.number="discountAmount"
                type="number"
                min="0"
                step="0.01"
                :disabled="isFreeTuition"
              />
            </div>
          </div>

          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input v-model="isFreeTuition" type="checkbox" class="size-4 rounded border-input accent-primary">
            <span>{{ t('students.freeTuition') }}</span>
          </label>
        </div>

        <div class="space-y-1.5">
          <Label for="student-form-notes">{{ t('students.notes') }}</Label>
          <Textarea id="student-form-notes" v-model="notes" rows="2" placeholder="Scholarship, sibling discount, or notes..." />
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
