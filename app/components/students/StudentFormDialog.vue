<script setup lang="ts">
import type { ClassDTO, StudentDTO } from '#shared/types/domain'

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
  'submit': [payload: { fullName: string, contact: string | null, classId: string | null }]
}>()

const { formatPrice, formatClassLabel } = useFormatters()
const fullName = ref('')
const contact = ref('')
const classId = ref('__none__')

const availableClasses = computed(() => {
  const currentId = props.student?.class_id
  return (props.classes ?? []).filter(c => c.active || c.id === currentId)
})

watch([() => props.open, () => props.student], ([isOpen, st]) => {
  if (!isOpen)
    return
  fullName.value = st?.full_name ?? ''
  contact.value = st?.contact ?? ''
  classId.value = st?.class_id ?? '__none__'
}, { immediate: true })

const isEditing = computed(() => Boolean(props.student))

function handleSubmit() {
  if (!fullName.value.trim())
    return
  emit('submit', {
    fullName: fullName.value.trim(),
    contact: contact.value.trim() || null,
    classId: classId.value === '__none__' ? null : classId.value,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Edit Student' : 'Add Student' }}</DialogTitle>
        <DialogDescription>
          {{ isEditing ? 'Update student info, contact, or assigned class.' : 'Collect only minimal info needed for class management.' }}
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="space-y-2">
          <Label for="student-form-name">Full Name</Label>
          <Input id="student-form-name" v-model="fullName" placeholder="e.g. Alice Nguyen" required />
        </div>
        <div class="space-y-2">
          <Label for="student-form-contact">Contact (optional)</Label>
          <Input id="student-form-contact" v-model="contact" placeholder="e.g. Parent phone" />
        </div>
        <div class="space-y-2">
          <Label for="student-form-class">Class</Label>
          <Select v-model="classId">
            <SelectTrigger id="student-form-class" class="w-full">
              <SelectValue placeholder="No class" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">
                No class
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
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="$emit('update:open', false)">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : (isEditing ? 'Save Changes' : 'Save Student') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
