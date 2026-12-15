<script setup lang="ts">
import type { ClassDTO, StudentDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

const props = defineProps<{
  classItem: ClassDTO | null
  students: StudentDTO[]
}>()

const emit = defineEmits<{
  close: []
  updated: []
}>()

const { t } = useLocale()
const { formatMoney, formatClassLabel } = useFormatters()

const selectedAssignId = ref('__none__')
const busyId = ref<string | null>(null)
const overrideDrafts = ref<Record<string, string>>({})

const enrolledStudents = computed(() => {
  if (!props.classItem)
    return []
  const cid = props.classItem.id
  return props.students.filter(s => s.classIds.includes(cid))
})

const assignableStudents = computed(() => {
  if (!props.classItem)
    return []
  const cid = props.classItem.id
  return props.students.filter(s => s.active && !s.classIds.includes(cid))
})

watch([() => props.classItem, () => props.students], ([cls, list]) => {
  if (!cls)
    return
  selectedAssignId.value = '__none__'
  const drafts: Record<string, string> = {}
  for (const s of list) {
    if (s.classIds.includes(cls.id)) {
      drafts[s.id] = s.custom_fee_override !== null && s.custom_fee_override !== undefined
        ? String(s.custom_fee_override)
        : ''
    }
  }
  overrideDrafts.value = drafts
}, { immediate: true })

async function assignStudent() {
  if (!props.classItem || selectedAssignId.value === '__none__')
    return
  markLocalMutation()
  busyId.value = selectedAssignId.value
  try {
    await $fetch(`/api/students/${selectedAssignId.value}`, {
      method: 'PATCH',
      body: { add_class_id: props.classItem.id },
    })
    selectedAssignId.value = '__none__'
    toast.success('Student added to class')
    emit('updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to add student')
  }
  finally {
    busyId.value = null
  }
}

async function unassignStudent(student: StudentDTO) {
  if (!props.classItem)
    return
  markLocalMutation()
  busyId.value = student.id
  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PATCH',
      body: { remove_class_id: props.classItem.id },
    })
    toast.success(`Removed ${student.full_name} from class`)
    emit('updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to remove student')
  }
  finally {
    busyId.value = null
  }
}

async function saveCustomOverride(student: StudentDTO) {
  const raw = (overrideDrafts.value[student.id] ?? '').trim()
  let parsed: number | null = null
  if (raw !== '') {
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0) {
      toast.error('Invalid custom fee amount')
      return
    }
    parsed = n
  }
  markLocalMutation()
  busyId.value = student.id
  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PATCH',
      body: { custom_fee_override: parsed },
    })
    toast.success(parsed === null ? 'Cleared custom fee override' : `Set custom fee override to $${parsed}`)
    emit('updated')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update custom fee')
  }
  finally {
    busyId.value = null
  }
}
</script>

<template>
  <Dialog :open="Boolean(classItem)" @update:open="val => { if (!val) emit('close') }">
    <DialogContent class="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {{ classItem ? formatClassLabel(classItem) : '' }} — {{ t('students.title') }}
        </DialogTitle>
        <DialogDescription>
          Default monthly fee: {{ classItem ? formatMoney(classItem.price, classItem.currency) : '' }}. Assign students or customize individual fees.
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-4">
        <div class="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center">
          <Select v-model="selectedAssignId">
            <SelectTrigger class="flex-1">
              <SelectValue placeholder="Add or move student into this class..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">
                Select student to assign...
              </SelectItem>
              <SelectItem v-for="stu in assignableStudents" :key="stu.id" :value="stu.id">
                {{ stu.full_name }}{{ stu.classes.length > 0 ? ` (also in ${stu.classes.map(c => formatClassLabel(c)).join(', ')})` : '' }}
              </SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            class="pressable"
            :disabled="selectedAssignId === '__none__' || Boolean(busyId)"
            @click="assignStudent"
          >
            <Icon name="i-lucide-user-plus" class="mr-1.5 size-4" />
            Assign
          </Button>
        </div>

        <div v-if="enrolledStudents.length === 0" class="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
          No students enrolled in this class yet.
        </div>

        <div v-else class="divide-y rounded-lg border">
          <div
            v-for="stu in enrolledStudents"
            :key="stu.id"
            class="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <NuxtLink :to="`/admin/students/${stu.id}`" class="font-medium hover:underline">
                  {{ stu.full_name }}
                </NuxtLink>
                <span v-if="stu.student_code" class="font-mono text-xs text-muted-foreground">
                  {{ stu.student_code }}
                </span>
                <Badge v-if="!stu.active" variant="secondary" class="text-[10px]">
                  {{ t('common.inactive') }}
                </Badge>
              </div>
              <p class="text-xs text-muted-foreground tabular-nums">
                {{ t('students.effectiveFee') }}:
                <strong>{{ stu.is_free_tuition ? t('status.waived') : formatMoney(stu.effectiveMonthlyFee, classItem?.currency || 'USD') }}</strong>
              </p>
            </div>

            <div class="flex items-center gap-1.5">
              <Input
                v-model="overrideDrafts[stu.id]"
                type="number"
                min="0"
                step="0.01"
                placeholder="Override $"
                class="h-8 w-28 text-xs tabular-nums"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="h-8 px-2.5 text-xs"
                :disabled="busyId === stu.id"
                @click="saveCustomOverride(stu)"
              >
                {{ t('common.save') }}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="h-8 px-2 text-xs text-destructive"
                :disabled="busyId === stu.id"
                @click="unassignStudent(stu)"
              >
                Remove
              </Button>
            </div>
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" @click="emit('close')">
          {{ t('common.close') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
