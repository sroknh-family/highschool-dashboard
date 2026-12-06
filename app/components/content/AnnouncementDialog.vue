<script setup lang="ts">
import type { AnnouncementCategory, AnnouncementDTO, ClassDTO } from '#shared/types/domain'
import { ANNOUNCEMENT_CATEGORIES } from '#shared/constants/content'
import { toast } from 'vue-sonner'

const props = withDefaults(defineProps<{
  open: boolean
  announcement?: AnnouncementDTO | null
  classes?: ClassDTO[]
}>(), {
  announcement: null,
  classes: () => [],
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'saved': []
}>()

const { formatClassLabel } = useFormatters()
const title = ref('')
const body = ref('')
const category = ref<AnnouncementCategory>('general')
const classId = ref<string>('__none__')
const pinned = ref(false)
const published = ref(true)
const saving = ref(false)

const isEditing = computed(() => Boolean(props.announcement))
const availableClasses = computed(() => {
  const currentId = props.announcement?.class_id
  return (props.classes ?? []).filter(c => c.active || c.id === currentId)
})

watch(() => [props.open, props.announcement] as const, ([isOpen, ann]) => {
  if (!isOpen)
    return
  if (ann) {
    title.value = ann.title
    body.value = ann.body
    category.value = ann.category || 'general'
    classId.value = ann.class_id || '__none__'
    pinned.value = ann.pinned
    published.value = ann.published
  }
  else {
    title.value = ''
    body.value = ''
    category.value = 'general'
    classId.value = '__none__'
    pinned.value = false
    published.value = true
  }
}, { immediate: true })

async function handleSave() {
  if (!title.value.trim() || !body.value.trim())
    return

  saving.value = true
  try {
    const payload = {
      title: title.value.trim(),
      body: body.value.trim(),
      category: category.value,
      class_id: classId.value === '__none__' ? null : classId.value,
      pinned: pinned.value,
      published: published.value,
    }

    if (props.announcement) {
      await $fetch(`/api/announcements/${props.announcement.id}`, {
        method: 'PATCH',
        body: payload,
      })
      toast.success('Announcement updated')
    }
    else {
      await $fetch('/api/announcements', {
        method: 'POST',
        body: payload,
      })
      toast.success(published.value ? 'Announcement published' : 'Draft saved')
    }

    emit('update:open', false)
    emit('saved')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save announcement')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="val => emit('update:open', val)">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Edit Announcement' : 'New Announcement' }}</DialogTitle>
        <DialogDescription>
          Target a specific class or all students, organize notices by category, or save as a draft first.
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div class="space-y-2">
          <Label for="ann-title">Title</Label>
          <Input id="ann-title" v-model="title" placeholder="Announcement title" required />
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2">
            <Label for="ann-cat">Category</Label>
            <Select v-model="category">
              <SelectTrigger id="ann-cat">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="cat in ANNOUNCEMENT_CATEGORIES" :key="cat.value" :value="cat.value">
                  {{ cat.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div class="space-y-2">
            <Label for="ann-class">Class</Label>
            <Select v-model="classId">
              <SelectTrigger id="ann-class">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  All Classes (General)
                </SelectItem>
                <SelectItem v-for="cls in availableClasses" :key="cls.id" :value="cls.id">
                  {{ formatClassLabel(cls) }} · {{ cls.teacher_name }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div class="space-y-2">
          <Label for="ann-body">Message</Label>
          <Textarea id="ann-body" v-model="body" placeholder="Write message for students..." rows="4" required />
        </div>

        <div class="flex flex-wrap gap-6 pt-1">
          <label class="flex items-center gap-2 text-sm">
            <Checkbox v-model="pinned" />
            Pin to top
          </label>
          <label class="flex items-center gap-2 text-sm">
            <Checkbox v-model="published" />
            Published (visible to students)
          </label>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" @click="emit('update:open', false)">
            Cancel
          </Button>
          <Button type="submit" :disabled="saving">
            {{ saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Announcement' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
