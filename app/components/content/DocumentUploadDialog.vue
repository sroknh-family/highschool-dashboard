<script setup lang="ts">
import type { ClassDTO, DocumentCategory } from '#shared/types/domain'
import {
  DOCUMENT_ACCEPT_ATTR,
  DOCUMENT_CATEGORIES,
  MAX_DOCUMENT_BYTES,
} from '#shared/constants/content'
import { toast } from 'vue-sonner'

const props = withDefaults(defineProps<{
  classes?: ClassDTO[]
  defaultClassId?: string | null
}>(), {
  classes: () => [],
  defaultClassId: null,
})

const emit = defineEmits<{ uploaded: [] }>()
const open = defineModel<boolean>('open', { default: false })
const { formatBytes, formatClassLabel } = useFormatters()

const title = ref('')
const description = ref('')
const category = ref<DocumentCategory>('general')
const classId = ref<string>('__none__')
const selectedFile = ref<File | null>(null)
const dragging = ref(false)
const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

function selectFile(file: File | null) {
  if (!file)
    return
  if (file.size > MAX_DOCUMENT_BYTES) {
    toast.error('File exceeds the 20 MB limit')
    return
  }
  selectedFile.value = file
  if (!title.value.trim()) {
    title.value = file.name
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  selectFile(input.files?.[0] || null)
}

function onDrop(event: DragEvent) {
  dragging.value = false
  selectFile(event.dataTransfer?.files?.[0] || null)
}

function resetForm() {
  title.value = ''
  description.value = ''
  category.value = 'general'
  classId.value = props.defaultClassId || '__none__'
  selectedFile.value = null
  dragging.value = false
  if (fileInput.value)
    fileInput.value.value = ''
}

watch(open, (val) => {
  if (val)
    classId.value = props.defaultClassId || '__none__'
  else
    resetForm()
})

async function handleSubmit() {
  if (!selectedFile.value) {
    toast.error('Please choose a file first')
    return
  }

  uploading.value = true
  try {
    const formData = new FormData()
    formData.append('file', selectedFile.value)
    formData.append('category', category.value)
    if (classId.value && classId.value !== '__none__')
      formData.append('class_id', classId.value)
    if (title.value.trim())
      formData.append('title', title.value.trim())
    if (description.value.trim())
      formData.append('description', description.value.trim())

    await $fetch('/api/documents', {
      method: 'POST',
      body: formData,
    })

    toast.success('Document uploaded')
    open.value = false
    emit('uploaded')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Upload failed')
  }
  finally {
    uploading.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Upload Document</DialogTitle>
        <DialogDescription>
          Files are stored privately and shared via 60-second signed links (max 20 MB).
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div
          class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors"
          :class="dragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-primary/50'"
          @click="fileInput?.click()"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <input
            ref="fileInput"
            type="file"
            class="hidden"
            :accept="DOCUMENT_ACCEPT_ATTR"
            @change="onFileChange"
          >
          <Icon name="i-lucide-upload-cloud" class="size-8 text-muted-foreground" />
          <template v-if="selectedFile">
            <p class="text-sm font-medium">
              {{ selectedFile.name }}
            </p>
            <p class="text-xs text-muted-foreground">
              {{ formatBytes(selectedFile.size) }} · Click or drop to replace
            </p>
          </template>
          <template v-else>
            <p class="text-sm font-medium">
              Drop a file here, or click to browse
            </p>
            <p class="text-xs text-muted-foreground">
              PDF, images, Word, Excel, PowerPoint, TXT, or CSV up to 20 MB
            </p>
          </template>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2 sm:col-span-2">
            <Label for="upload-doc-title">Title</Label>
            <Input id="upload-doc-title" v-model="title" placeholder="e.g. Week 6 Worksheet" />
          </div>

          <div class="space-y-2">
            <Label for="upload-doc-cat">Type</Label>
            <Select v-model="category">
              <SelectTrigger id="upload-doc-cat">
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
            <Label for="upload-doc-class">Class</Label>
            <Select v-model="classId">
              <SelectTrigger id="upload-doc-class">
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

          <div class="space-y-2 sm:col-span-2">
            <Label for="upload-doc-desc">Description (optional)</Label>
            <Textarea id="upload-doc-desc" v-model="description" placeholder="Short summary for students..." rows="2" />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="open = false">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="uploading || !selectedFile">
            {{ uploading ? 'Uploading...' : 'Upload' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
