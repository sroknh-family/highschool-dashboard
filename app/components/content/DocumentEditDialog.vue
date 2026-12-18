<script setup lang="ts">
import type { ClassDTO, DocumentCategory, DocumentDTO, DocumentFolderDTO } from '#shared/types/domain'
import {
  CLASS_GRADES,
  DOCUMENT_CATEGORIES,
  getAcademicYearOptions,
  normalizeAcademicYear,
} from '#shared/constants/content'
import { toast } from 'vue-sonner'
import { buildFolderPathMap } from '~/utils/documentFolders'

const props = withDefaults(defineProps<{
  document: DocumentDTO | null
  classes?: ClassDTO[]
  folders?: DocumentFolderDTO[]
}>(), {
  classes: () => [],
  folders: () => [],
})

const emit = defineEmits<{
  close: []
  updated: []
}>()

const { t } = useLocale()
const { settings } = useSchoolSettings()
const { formatClassLabel } = useFormatters()
const title = ref('')
const description = ref('')
const category = ref<DocumentCategory>('general')
const folderId = ref<string>('__none__')
const grade = ref<string>('__none__')
const academicYearSelection = ref<string>(normalizeAcademicYear(settings.value.academic_year) || '2026-2027')
const customAcademicYear = ref('')
const classId = ref<string>('__none__')
const isPublic = ref(false)
const saving = ref(false)

const yearOptions = computed(() =>
  getAcademicYearOptions(settings.value.academic_year, [props.document?.academic_year]),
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

watch(() => props.document, (doc) => {
  if (!doc)
    return
  title.value = doc.title
  description.value = doc.description || ''
  category.value = doc.category || 'general'
  folderId.value = doc.folder_id || '__none__'
  grade.value = doc.grade || doc.classInfo?.grade || '__none__'
  classId.value = doc.class_id || '__none__'
  isPublic.value = Boolean(doc.is_public)

  const docYear = normalizeAcademicYear(doc.academic_year || settings.value.academic_year) || '2026-2027'
  if (yearOptions.value.includes(docYear)) {
    academicYearSelection.value = docYear
    customAcademicYear.value = ''
  }
  else {
    academicYearSelection.value = '__custom__'
    customAcademicYear.value = docYear
  }
}, { immediate: true })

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

async function handleSave() {
  if (!props.document || !title.value.trim())
    return
  if (!resolvedAcademicYear.value || resolvedAcademicYear.value.length < 4) {
    toast.error('Please select or enter an academic year (e.g. 2026-2027)')
    return
  }

  markLocalMutation(['documents'])
  saving.value = true
  try {
    await $fetch(`/api/documents/${props.document.id}`, {
      method: 'PATCH',
      body: {
        title: title.value.trim(),
        description: description.value.trim() || null,
        category: category.value,
        folder_id: folderId.value === '__none__' ? null : folderId.value,
        grade: grade.value === '__none__' ? null : grade.value,
        academic_year: resolvedAcademicYear.value,
        class_id: isPublic.value || classId.value === '__none__' ? null : classId.value,
        is_public: isPublic.value,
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
    <DialogContent class="max-h-[90svh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Edit Document Details</DialogTitle>
        <DialogDescription>
          Update the title, folder, grade, academic year, or public visibility.
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div class="space-y-2">
          <Label for="edit-doc-title">Title</Label>
          <Input id="edit-doc-title" v-model="title" required />
        </div>

        <div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2 sm:col-span-2">
              <Label for="edit-doc-folder">Folder</Label>
              <Select v-model="folderId">
                <SelectTrigger id="edit-doc-folder" class="w-full">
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
              <Label for="edit-doc-grade">Grade Level</Label>
              <Select v-model="grade">
                <SelectTrigger id="edit-doc-grade" class="w-full">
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
              <Label for="edit-doc-year">{{ t('documents.academicYear') }}</Label>
              <Select v-model="academicYearSelection">
                <SelectTrigger id="edit-doc-year" class="w-full">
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
              <Label for="edit-doc-custom-year">Custom Academic Year</Label>
              <Input
                id="edit-doc-custom-year"
                v-model="customAcademicYear"
                placeholder="e.g. 2023-2024"
                maxlength="32"
              />
            </div>
          </MotionSmoothCollapse>

          <div class="grid gap-4 pt-4 sm:grid-cols-2">
            <div class="space-y-2">
              <Label for="edit-doc-cat">Type</Label>
              <Select v-model="category">
                <SelectTrigger id="edit-doc-cat" class="w-full">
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
                <Label for="edit-doc-class">Specific Group (optional)</Label>
                <Select v-model="classId">
                  <SelectTrigger id="edit-doc-class" class="w-full">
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
          </div>
        </div>

        <div class="space-y-2">
          <Label for="edit-doc-desc">Description (optional)</Label>
          <Textarea id="edit-doc-desc" v-model="description" rows="3" />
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
