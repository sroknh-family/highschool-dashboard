<script setup lang="ts">
import type { AppUserDTO, ClassDTO } from '#shared/types/domain'

const props = withDefaults(defineProps<{
  user: AppUserDTO | null
  classes?: ClassDTO[]
  saving?: boolean
}>(), {
  classes: () => [],
  saving: false,
})

const emit = defineEmits<{
  close: []
  submit: [payload: { userId: string, fullName: string, contact: string | null, classId: string | null }]
}>()

const { formatPrice, formatClassLabel } = useFormatters()
const fullName = ref('')
const contact = ref('')
const classId = ref('__none__')

const activeClasses = computed(() => (props.classes ?? []).filter(c => c.active))

watch(() => props.user, (u) => {
  if (!u)
    return
  fullName.value = u.name || (u.username ? `@${u.username}` : '')
  contact.value = u.username ? `@${u.username}` : ''
  classId.value = '__none__'
})

function handleSubmit() {
  if (!props.user || !fullName.value.trim())
    return
  emit('submit', {
    userId: props.user.id,
    fullName: fullName.value.trim(),
    contact: contact.value.trim() || null,
    classId: classId.value === '__none__' ? null : classId.value,
  })
}
</script>

<template>
  <Dialog :open="Boolean(user)" @update:open="val => { if (!val) $emit('close') }">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Fill Student Info & Approve</DialogTitle>
        <DialogDescription>
          Create a student record for {{ user?.name || user?.username || user?.telegram_id }} and approve their account in one step.
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div class="space-y-2">
          <Label for="fill-student-name">Student Full Name</Label>
          <Input id="fill-student-name" v-model="fullName" placeholder="e.g. Sokha Dara" required />
        </div>
        <div class="space-y-2">
          <Label for="fill-student-contact">Contact (optional)</Label>
          <Input id="fill-student-contact" v-model="contact" placeholder="Phone number or @username" />
        </div>
        <div>
          <div class="space-y-2">
            <Label for="fill-student-class">Class (sets monthly fee)</Label>
            <Select v-model="classId">
              <SelectTrigger id="fill-student-class" class="w-full">
                <SelectValue placeholder="No class (assign later)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  No class (assign later)
                </SelectItem>
                <SelectItem
                  v-for="cls in activeClasses"
                  :key="cls.id"
                  :value="cls.id"
                >
                  {{ formatClassLabel(cls) }} · {{ formatPrice(cls.price, cls.currency) }} ({{ cls.schedule_time }})
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <MotionSmoothCollapse :open="activeClasses.length === 0" :inert="activeClasses.length > 0">
            <p class="pt-1.5 text-xs text-muted-foreground">
              No classes yet — create a class in Classes to set monthly fees automatically.
            </p>
          </MotionSmoothCollapse>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="$emit('close')">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : 'Create & Approve' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
