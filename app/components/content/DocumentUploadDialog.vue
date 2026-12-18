<script setup lang="ts">
import type { ClassDTO, DocumentCategory, DocumentFolderDTO } from '#shared/types/domain'
import {
  CLASS_GRADES,
  DOCUMENT_ACCEPT_ATTR,
  DOCUMENT_CATEGORIES,
  getAcademicYearOptions,
  MAX_DOCUMENT_BYTES,
  normalizeAcademicYear,
} from '#shared/constants/content'
import { toast } from 'vue-sonner'
import { buildFolderPathMap } from '~/utils/documentFolders'

const props = withDefaults(defineProps<{
  classes?: ClassDTO[]
  folders?: DocumentFolderDTO[]
  defaultClassId?: string | null
  defaultGrade?: string | null
  defaultAcademicYear?: string | null
  defaultFolderId?: string | null
  defaultIsPublic?: boolean
}>(), {
  classes: () => [],
  folders: () => [],
  defaultClassId: null,
  defaultGrade: null,
  defaultAcademicYear: null,
  defaultFolderId: null,
  defaultIsPublic: false,
})

const emit = defineEmits<{ uploaded: [] }>()
const open = defineModel<boolean>('open', { default: false })
const { t } = useLocale()
const { settings } = useSchoolSettings()
const { formatBytes, formatClassLabel } = useFormatters()

const title = ref('')
const description = ref('')
const category = ref<DocumentCategory>('general')
const folderId = ref<string>('__none__')
const grade = ref<string>('__none__')
const academicYearSelection = ref<string>(normalizeAcademicYear(settings.value.academic_year) || '2026-2027')
const customAcademicYear = ref('')
const classId = ref<string>('__none__')
const isPublic = ref(false)
const selectedFile = ref<File | null>(null)
const dragging = ref(false)
const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const yearOptions = computed(() =>
  getAcademicYearOptions(settings.value.academic_year, [props.defaultAcademicYear]),
)

const resolvedAcademicYear = computed(() => {
  if (academicYearSelection.value === '__custom__') {
    return normalizeAcademicYear(customAcademicYear.value)
  }
  return normalizeAcademicYear(academicYearSelection.value)
})

const folderPathMap = computed(() => buildFolderPathMap(props.folders))
const folderOptions = computed(() =>
  props.folders
    .map(f => ({ id: f.id, label: folderPathMap.value.get(f.id) || f.name }))
    .sort((a, b) => a.label.localeCompare(b.label)),
)

const filteredClasses = computed(() => {
  const list = props.classes ?? []
  if (grade.value === '__none__')
    return list
  return list.filter(c => c.grade === grade.value || c.id === classId.value)
})

const visibilityHint = computed(() => {
  const yearLabel = resolvedAcademicYear.value || settings.value.academic_year
  if (isPublic.value) {
    return `Public: anyone can view & download this document on /library without logging in (${yearLabel}).`
  }
  if (classId.value !== '__none__') {
    const cls = props.classes.find(c => c.id === classId.value)
    return `Visible only to students in ${cls ? formatClassLabel(cls) : 'this class'} (${yearLabel}).`
  }
  if (grade.value !== '__none__') {
    return `Visible to all ${grade.value} students across every group & future years (${yearLabel}).`
  }
  return `Visible to all enrolled students across every grade (${yearLabel}).`
})

function applyDefaults() {
  const defaultCls = props.defaultClassId
    ? props.classes.find(c => c.id === props.defaultClassId) ?? null
    : null
  const defaultFolder = props.defaultFolderId
    ? props.folders.find(f => f.id === props.defaultFolderId) ?? null
    : null

  folderId.value = props.defaultFolderId || '__none__'
  grade.value = props.defaultGrade || defaultFolder?.grade || defaultCls?.grade || '__none__'
  classId.value = props.defaultClassId || defaultFolder?.class_id || '__none__'
  isPublic.value = defaultFolder ? Boolean(defaultFolder.is_public) : Boolean(props.defaultIsPublic)

  const targetYear = normalizeAcademicYear(
    props.defaultAcademicYear || defaultFolder?.academic_year || settings.value.academic_year,
  ) || '2026-2027'
  if (yearOptions.value.includes(targetYear)) {
    academicYearSelection.value = targetYear
    customAcademicYear.value = ''
  }
  else {
    academicYearSelection.value = '__custom__'
    customAcademicYear.value = targetYear
  }
}

watch(folderId, (nextFolderId) => {
  if (nextFolderId === '__none__')
    return
  const selected = props.folders.find(f => f.id === nextFolderId)
  if (!selected)
    return
  if (selected.grade && grade.value === '__none__')
    grade.value = selected.grade
  if (selected.is_public)
    isPublic.value = true
  if (selected.academic_year && yearOptions.value.includes(selected.academic_year))
    academicYearSelection.value = selected.academic_year
})

watch(grade, (nextGrade) => {
  if (nextGrade === '__none__' || classId.value === '__none__')
    return
  const selected = props.classes.find(c => c.id === classId.value)
  if (selected && selected.grade && selected.grade !== nextGrade) {
    classId.value = '__none__'
  }
})

watch(classId, (nextClassId) => {
  if (nextClassId === '__none__')
    return
  const selected = props.classes.find(c => c.id === nextClassId)
  if (selected?.grade && grade.value === '__none__') {
    grade.value = selected.grade
  }
})

watch(isPublic, (nextPublic) => {
  if (nextPublic) {
    classId.value = '__none__'
  }
})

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
  applyDefaults()
  selectedFile.value = null
  dragging.value = false
  if (fileInput.value)
    fileInput.value.value = ''
}

watch(open, (val) => {
  if (val)
    applyDefaults()
  else
    resetForm()
})

async function handleSubmit() {
  if (!selectedFile.value) {
    toast.error('Please choose a file first')
    return
  }
  if (!resolvedAcademicYear.value || resolvedAcademicYear.value.length < 4) {
    toast.error('Please select or enter an academic year (e.g. 2026-2027)')
    return
  }

  markLocalMutation(['documents'])
  uploading.value = true
  try {
    const formData = new FormData()
    formData.append('file', selectedFile.value)
    formData.append('category', category.value)
    formData.append('academic_year', resolvedAcademicYear.value)
    formData.append('is_public', isPublic.value ? 'true' : 'false')
    if (folderId.value && folderId.value !== '__none__')
      formData.append('folder_id', folderId.value)
    if (grade.value && grade.value !== '__none__')
      formData.append('grade', grade.value)
    if (!isPublic.value && classId.value && classId.value !== '__none__')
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
    <DialogContent class="max-h-[90svh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Upload Document</DialogTitle>
        <DialogDescription>
          Save files into folders by Grade and Academic Year, or publish them to the public library (max 20 MB).
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div
          class="motion-card pressable flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-5 text-center transition-colors"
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
          <Transition name="fade-swap" mode="out-in">
            <div v-if="selectedFile" :key="selectedFile.name" class="space-y-0.5">
              <p class="text-sm font-medium">
                {{ selectedFile.name }}
              </p>
              <p class="text-xs text-muted-foreground">
                {{ formatBytes(selectedFile.size) }} · Click or drop to replace
              </p>
            </div>
            <div v-else key="empty-dropzone" class="space-y-0.5">
              <p class="text-sm font-medium">
                Drop a file here, or click to browse
              </p>
              <p class="text-xs text-muted-foreground">
                PDF, images, Word, Excel, PowerPoint, TXT, or CSV up to 20 MB
              </p>
            </div>
          </Transition>
        </div>

        <MotionSmoothCollapse :open="uploading" :inert="!uploading">
          <div class="flex items-center gap-2.5 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-primary">
            <Icon name="i-lucide-loader-2" class="size-4 shrink-0 animate-spin" />
            <span class="truncate font-medium">Uploading {{ selectedFile?.name || 'document' }}...</span>
          </div>
        </MotionSmoothCollapse>

        <div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2 sm:col-span-2">
              <Label for="upload-doc-title">Title</Label>
              <Input id="upload-doc-title" v-model="title" placeholder="e.g. Chapter 3 Quadratic Equations" />
            </div>

            <div class="space-y-2 sm:col-span-2">
              <Label for="upload-doc-folder">Folder</Label>
              <Select v-model="folderId">
                <SelectTrigger id="upload-doc-folder" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    {{ t('documents.rootFolder') }} (No folder)
                  </SelectItem>
                  <SelectItem v-for="f in folderOptions" :key="f.id" :value="f.id">
                    {{ f.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div class="space-y-2">
              <Label for="upload-doc-grade">Grade Level</Label>
              <Select v-model="grade">
                <SelectTrigger id="upload-doc-grade" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    {{ t('documents.generalAllStudents') }}
                  </SelectItem>
                  <SelectItem v-for="g in CLASS_GRADES" :key="g.value" :value="g.value">
                    {{ g.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div class="space-y-2">
              <Label for="upload-doc-year">{{ t('documents.academicYear') }}</Label>
              <Select v-model="academicYearSelection">
                <SelectTrigger id="upload-doc-year" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="yr in yearOptions" :key="yr" :value="yr">
                    {{ yr }}{{ yr === settings.academic_year ? ` (${t('documents.currentYear')})` : '' }}
                  </SelectItem>
                  <SelectItem value="__custom__">
                    Custom year...
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <MotionSmoothCollapse
            :open="academicYearSelection === '__custom__'"
            :inert="academicYearSelection !== '__custom__'"
          >
            <div class="space-y-2 pt-4">
              <Label for="upload-doc-custom-year">Custom Academic Year</Label>
              <Input
                id="upload-doc-custom-year"
                v-model="customAcademicYear"
                placeholder="e.g. 2023-2024"
                maxlength="32"
              />
            </div>
          </MotionSmoothCollapse>

          <div class="grid gap-4 pt-4 sm:grid-cols-2">
            <div class="space-y-2">
              <Label for="upload-doc-cat">Type</Label>
              <Select v-model="category">
                <SelectTrigger id="upload-doc-cat" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="cat in DOCUMENT_CATEGORIES" :key="cat.value" :value="cat.value">
                    {{ cat.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <MotionSmoothCollapse :open="!isPublic" :inert="isPublic">
              <div class="space-y-2">
                <Label for="upload-doc-class">Specific Group (optional)</Label>
                <Select v-model="classId">
                  <SelectTrigger id="upload-doc-class" class="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      {{ grade !== '__none__' ? t('documents.allGroupsInGrade') : t('documents.generalAllStudents') }}
                    </SelectItem>
                    <SelectItem v-for="cls in filteredClasses" :key="cls.id" :value="cls.id">
                      {{ formatClassLabel(cls) }} · {{ cls.teacher_name }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </MotionSmoothCollapse>

            <div class="space-y-2 sm:col-span-2">
              <Label for="upload-doc-desc">Description (optional)</Label>
              <Textarea id="upload-doc-desc" v-model="description" placeholder="Short summary for students..." rows="2" />
            </div>
          </div>
        </div>

        <label class="motion-row flex cursor-pointer items-start gap-2.5 rounded-lg border bg-muted/30 p-3 text-sm">
          <input v-model="isPublic" type="checkbox" class="mt-0.5 size-4 rounded border-input accent-primary">
          <span class="space-y-0.5">
            <span class="block font-medium">Make public</span>
            <span class="block text-xs text-muted-foreground">
              Visible on the <code class="font-mono">/library</code> page for anyone without logging in.
            </span>
          </span>
        </label>

        <p class="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Icon name="i-lucide-info" class="size-3.5 shrink-0 text-primary" />
          <Transition name="fade-swap" mode="out-in">
            <span :key="visibilityHint">{{ visibilityHint }}</span>
          </Transition>
        </p>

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
