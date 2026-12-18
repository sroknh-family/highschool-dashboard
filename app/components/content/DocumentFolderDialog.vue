<script setup lang="ts">
import type { ClassDTO, DocumentFolderDTO } from '#shared/types/domain'
import {
  CLASS_GRADES,
  getAcademicYearOptions,
  normalizeAcademicYear,
} from '#shared/constants/content'
import { toast } from 'vue-sonner'
import { buildFolderPathMap, getDescendantFolderIds } from '~/utils/documentFolders'

const props = withDefaults(defineProps<{
  folder?: DocumentFolderDTO | null
  folders?: DocumentFolderDTO[]
  classes?: ClassDTO[]
  defaultParentId?: string | null
  defaultGrade?: string | null
  defaultAcademicYear?: string | null
  defaultIsPublic?: boolean
}>(), {
  folder: null,
  folders: () => [],
  classes: () => [],
  defaultParentId: null,
  defaultGrade: null,
  defaultAcademicYear: null,
  defaultIsPublic: false,
})

const emit = defineEmits<{ saved: [folder: DocumentFolderDTO] }>()
const open = defineModel<boolean>('open', { default: false })

const { t } = useLocale()
const { settings } = useSchoolSettings()
const { formatClassLabel } = useFormatters()

const name = ref('')
const parentId = ref<string>('__root__')
const grade = ref<string>('__none__')
const academicYearSelection = ref<string>(normalizeAcademicYear(settings.value.academic_year) || '2026-2027')
const customAcademicYear = ref('')
const classId = ref<string>('__none__')
const isPublic = ref(false)
const cascadeVisibility = ref(true)
const saving = ref(false)

const isEditing = computed(() => Boolean(props.folder))

const yearOptions = computed(() =>
  getAcademicYearOptions(settings.value.academic_year, [
    props.folder?.academic_year,
    props.defaultAcademicYear,
  ]),
)

const resolvedAcademicYear = computed(() => {
  if (academicYearSelection.value === '__custom__') {
    return normalizeAcademicYear(customAcademicYear.value)
  }
  return normalizeAcademicYear(academicYearSelection.value)
})

const folderPathMap = computed(() => buildFolderPathMap(props.folders))

const availableParentFolders = computed(() => {
  const excluded = props.folder
    ? getDescendantFolderIds(props.folders, props.folder.id)
    : new Set<string>()
  return props.folders
    .filter(f => !excluded.has(f.id))
    .map(f => ({
      id: f.id,
      label: folderPathMap.value.get(f.id) || f.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
})

const filteredClasses = computed(() => {
  const list = props.classes ?? []
  if (grade.value === '__none__')
    return list
  return list.filter(c => c.grade === grade.value || c.id === classId.value)
})

const visibilityChanged = computed(() =>
  Boolean(props.folder && props.folder.is_public !== isPublic.value),
)

function applyDefaults() {
  if (props.folder) {
    name.value = props.folder.name
    parentId.value = props.folder.parent_id || '__root__'
    grade.value = props.folder.grade || props.folder.classInfo?.grade || '__none__'
    classId.value = props.folder.class_id || '__none__'
    isPublic.value = Boolean(props.folder.is_public)
    cascadeVisibility.value = true

    const targetYear = normalizeAcademicYear(props.folder.academic_year || settings.value.academic_year) || '2026-2027'
    if (yearOptions.value.includes(targetYear)) {
      academicYearSelection.value = targetYear
      customAcademicYear.value = ''
    }
    else {
      academicYearSelection.value = '__custom__'
      customAcademicYear.value = targetYear
    }
    return
  }

  const parentFolder = props.defaultParentId
    ? props.folders.find(f => f.id === props.defaultParentId) ?? null
    : null

  name.value = ''
  parentId.value = props.defaultParentId || '__root__'
  grade.value = props.defaultGrade || parentFolder?.grade || '__none__'
  classId.value = parentFolder?.class_id || '__none__'
  isPublic.value = parentFolder ? Boolean(parentFolder.is_public) : Boolean(props.defaultIsPublic)
  cascadeVisibility.value = true

  const targetYear = normalizeAcademicYear(
    props.defaultAcademicYear || parentFolder?.academic_year || settings.value.academic_year,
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

watch([open, () => props.folder], ([isOpen]) => {
  if (isOpen)
    applyDefaults()
}, { immediate: true })

watch(parentId, (nextParentId) => {
  if (isEditing.value || nextParentId === '__root__')
    return
  const parent = props.folders.find(f => f.id === nextParentId)
  if (!parent)
    return
  if (parent.grade && grade.value === '__none__')
    grade.value = parent.grade
  if (parent.is_public)
    isPublic.value = true
})

watch(grade, (nextGrade) => {
  if (nextGrade === '__none__' || classId.value === '__none__')
    return
  const selected = props.classes.find(c => c.id === classId.value)
  if (selected && selected.grade && selected.grade !== nextGrade) {
    classId.value = '__none__'
  }
})

watch(isPublic, (nextPublic) => {
  if (nextPublic) {
    classId.value = '__none__'
  }
})

async function handleSubmit() {
  if (!name.value.trim()) {
    toast.error('Please enter a folder name')
    return
  }
  if (!resolvedAcademicYear.value || resolvedAcademicYear.value.length < 4) {
    toast.error('Please select or enter an academic year')
    return
  }

  markLocalMutation(['documents'])
  saving.value = true
  try {
    const payload = {
      name: name.value.trim(),
      parent_id: parentId.value === '__root__' ? null : parentId.value,
      grade: grade.value === '__none__' ? null : grade.value,
      academic_year: resolvedAcademicYear.value,
      class_id: isPublic.value || classId.value === '__none__' ? null : classId.value,
      is_public: isPublic.value,
    }

    const saved = props.folder
      ? await $fetch<DocumentFolderDTO>(`/api/document-folders/${props.folder.id}`, {
          method: 'PATCH',
          body: {
            ...payload,
            cascadeVisibility: visibilityChanged.value ? cascadeVisibility.value : false,
          },
        })
      : await $fetch<DocumentFolderDTO>('/api/document-folders', {
          method: 'POST',
          body: payload,
        })

    toast.success(props.folder ? 'Folder updated' : `Created folder "${saved.name}"`)
    open.value = false
    emit('saved', saved)
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save folder')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? t('documents.editFolder') : t('documents.newFolder') }}</DialogTitle>
        <DialogDescription>
          Create nested folders to organize lessons, homework, and exam packs cleanly for students or the public library.
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2 sm:col-span-2">
              <Label for="folder-name">{{ t('documents.folderName') }}</Label>
              <Input
                id="folder-name"
                v-model="name"
                placeholder="e.g. Chapter 1: Equations, BacII Past Exams"
                maxlength="120"
                required
              />
            </div>

            <div class="space-y-2 sm:col-span-2">
              <Label for="folder-parent">{{ t('documents.parentFolder') }}</Label>
              <Select v-model="parentId">
                <SelectTrigger id="folder-parent" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__root__">
                    {{ t('documents.rootFolder') }}
                  </SelectItem>
                  <SelectItem v-for="item in availableParentFolders" :key="item.id" :value="item.id">
                    {{ item.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div class="space-y-2">
              <Label for="folder-grade">Grade Level</Label>
              <Select v-model="grade">
                <SelectTrigger id="folder-grade" class="w-full">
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
              <Label for="folder-year">{{ t('documents.academicYear') }}</Label>
              <Select v-model="academicYearSelection">
                <SelectTrigger id="folder-year" class="w-full">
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
              <Label for="folder-custom-year">Custom Academic Year</Label>
              <Input
                id="folder-custom-year"
                v-model="customAcademicYear"
                placeholder="e.g. 2023-2024"
                maxlength="32"
              />
            </div>
          </MotionSmoothCollapse>

          <MotionSmoothCollapse :open="!isPublic" :inert="isPublic">
            <div class="space-y-2 pt-4">
              <Label for="folder-class">Specific Group (optional)</Label>
              <Select v-model="classId">
                <SelectTrigger id="folder-class" class="w-full">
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

        <div class="rounded-lg border bg-muted/30 p-3">
          <label class="motion-row -m-1.5 flex cursor-pointer items-start gap-2.5 rounded-md p-1.5 text-sm">
            <input v-model="isPublic" type="checkbox" class="mt-0.5 size-4 rounded border-input accent-primary">
            <span class="space-y-0.5">
              <span class="block font-medium">Make folder public</span>
              <span class="block text-xs text-muted-foreground">
                Anyone with the <code class="font-mono">/library</code> link can open this folder without logging in.
              </span>
            </span>
          </label>

          <MotionSmoothCollapse :open="visibilityChanged" :inert="!visibilityChanged">
            <label class="flex cursor-pointer items-center gap-2.5 pt-2.5 pl-6 text-xs text-muted-foreground">
              <input v-model="cascadeVisibility" type="checkbox" class="size-3.5 rounded border-input accent-primary">
              <span>Also update all subfolders &amp; documents inside this folder</span>
            </label>
          </MotionSmoothCollapse>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="open = false">
            Cancel
          </Button>
          <Button type="submit" class="pressable" :disabled="saving || !name.trim()">
            {{ saving ? 'Saving...' : (isEditing ? 'Save Folder' : 'Create Folder') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
