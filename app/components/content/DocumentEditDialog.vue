<script setup lang="ts">
import type { ClassDTO, DocumentCategory, DocumentDTO } from '#shared/types/domain'
import { DOCUMENT_CATEGORIES } from '#shared/constants/content'
import { toast } from 'vue-sonner'

const props = withDefaults(defineProps<{
  document: DocumentDTO | null
  classes?: ClassDTO[]
}>(), {
  classes: () => [],
})

const emit = defineEmits<{
  close: []
  updated: []
}>()

const { formatClassLabel } = useFormatters()
const title = ref('')
const description = ref('')
const category = ref<DocumentCategory>('general')
const classId = ref<string>('__none__')
const saving = ref(false)

watch(() => props.document, (doc) => {
  if (!doc)
    return
  title.value = doc.title
  description.value = doc.description || ''
  category.value = doc.category || 'general'
  classId.value = doc.class_id || '__none__'
}, { immediate: true })

async function handleSave() {
  if (!props.document || !title.value.trim())
    return

  saving.value = true
  try {
    await $fetch(`/api/documents/${props.document.id}`, {
      method: 'PATCH',
      body: {
        title: title.value.trim(),
        description: description.value.trim() || null,
        category: category.value,
        class_id: classId.value === '__none__' ? null : classId.value,
      },
    })
    toast.success('Document updated')
    emit('updated')
    emit('close')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update document')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="Boolean(document)" @update:open="val => { if (!val) emit('close') }">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Edit Document Details</DialogTitle>
        <DialogDescription>
          Update the title, category, or student-facing description.
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div class="space-y-2">
          <Label for="edit-doc-title">Title</Label>
          <Input id="edit-doc-title" v-model="title" required />
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2">
            <Label for="edit-doc-cat">Type</Label>
            <Select v-model="category">
              <SelectTrigger id="edit-doc-cat">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="cat in DOCUMENT_CATEGORIES" :key="cat.value" :value="cat.value">
                  {{ cat.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div class="space-y-2">
            <Label for="edit-doc-class">Class</Label>
            <Select v-model="classId">
              <SelectTrigger id="edit-doc-class">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  General (All Students)
                </SelectItem>
                <SelectItem v-for="cls in classes" :key="cls.id" :value="cls.id">
                  {{ formatClassLabel(cls) }} · {{ cls.teacher_name }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div class="space-y-2">
          <Label for="edit-doc-desc">Description (optional)</Label>
          <Textarea id="edit-doc-desc" v-model="description" rows="3" />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="emit('close')">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? 'Saving...' : 'Save Changes' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
