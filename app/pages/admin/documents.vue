<script setup lang="ts">
import type { ClassDTO, DocumentDTO, DocumentFolderDTO } from '#shared/types/domain'
import { CLASS_GRADES, DOCUMENT_CATEGORIES, normalizeAcademicYear } from '#shared/constants/content'
import { toast } from 'vue-sonner'
import { buildFolderPathMap, getFolderBreadcrumb } from '~/utils/documentFolders'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const { t } = useLocale()
const { settings } = useSchoolSettings()
const { formatBytes, formatDate, formatClassLabel, documentFileIcon, documentCategoryLabel } = useFormatters()

const search = ref('')
const selectedCategory = ref('all')
const selectedGrade = ref(typeof route.query.grade === 'string' && route.query.grade ? route.query.grade : 'all')
const selectedYear = ref(typeof route.query.year === 'string' && route.query.year ? normalizeAcademicYear(route.query.year) : 'all')
const selectedVisibility = ref<'all' | 'private' | 'public'>('all')
const selectedClass = ref(typeof route.query.classId === 'string' && route.query.classId ? route.query.classId : 'all')
const currentFolderId = ref<string | null>(typeof route.query.folder === 'string' && route.query.folder ? route.query.folder : null)

const showUpload = ref(false)
const uploadPrefillYear = ref<string | null>(null)
const editingDoc = ref<DocumentDTO | null>(null)

const showFolderDialog = ref(false)
const editingFolder = ref<DocumentFolderDTO | null>(null)
const deletingFolder = ref<DocumentFolderDTO | null>(null)
const deletingDoc = ref<DocumentDTO | null>(null)
const deletingItem = ref(false)

const categoryOptions = computed(() => [
  { value: 'all', label: 'All Types' },
  ...DOCUMENT_CATEGORIES.map(c => ({ value: c.value, label: c.label })),
])

const visibilityOptions = computed(() => [
  { value: 'all', label: t('common.all') },
  { value: 'private', label: t('documents.enrolledOnly') },
  { value: 'public', label: t('documents.public') },
])

const { data: documents, pending, error, refresh } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'admin-documents',
})
const { data: folders, pending: pendingFolders, refresh: refreshFolders } = useInstantFetch<DocumentFolderDTO[]>('/api/document-folders', {
  key: 'admin-document-folders',
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['documents', 'classes'], () => {
  void refresh()
  void refreshFolders()
  void refreshClasses()
})

watch(() => route.query.grade, (val) => {
  selectedGrade.value = typeof val === 'string' && val ? val : 'all'
})

watch(() => route.query.year, (val) => {
  selectedYear.value = typeof val === 'string' && val ? normalizeAcademicYear(val) : 'all'
})

watch(() => route.query.classId, (val) => {
  selectedClass.value = typeof val === 'string' && val ? val : 'all'
})

watch(() => route.query.folder, (val) => {
  currentFolderId.value = typeof val === 'string' && val ? val : null
})

watch(folders, (list) => {
  if (currentFolderId.value && list && !list.some(f => f.id === currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const folderPathMap = computed(() => buildFolderPathMap(folders.value ?? []))
const breadcrumbPath = computed(() => getFolderBreadcrumb(folders.value ?? [], currentFolderId.value))
const currentFolder = computed(() => breadcrumbPath.value[breadcrumbPath.value.length - 1] ?? null)

const gradeFilterOptions = computed(() => {
  const list = documents.value ?? []
  const counts = new Map<string, number>()
  let generalCount = 0

  for (const doc of list) {
    const g = doc.grade || doc.classInfo?.grade || null
    if (g)
      counts.set(g, (counts.get(g) ?? 0) + 1)
    else
      generalCount++
  }

  return [
    { value: 'all', label: `${t('common.allGrades')} (${list.length})` },
    ...CLASS_GRADES.map(g => ({
      value: g.value,
      label: `${g.label} (${counts.get(g.value) ?? 0})`,
    })),
    { value: 'general', label: `General (${generalCount})` },
  ]
})

const yearFilterOptions = computed(() => {
  const yearSet = new Set<string>()
  const current = normalizeAcademicYear(settings.value.academic_year)
  if (current)
    yearSet.add(current)

  for (const doc of documents.value ?? []) {
    const yr = normalizeAcademicYear(doc.academic_year)
    if (yr)
      yearSet.add(yr)
  }
  for (const folder of folders.value ?? []) {
    const yr = normalizeAcademicYear(folder.academic_year)
    if (yr)
      yearSet.add(yr)
  }

  const sorted = [...yearSet].sort((a, b) => b.localeCompare(a))
  return [
    { value: 'all', label: t('documents.allYears') },
    ...sorted.map(yr => ({
      value: yr,
      label: yr === current ? `${yr} · ${t('documents.currentYear')}` : yr,
    })),
  ]
})

const classFilterOptions = computed(() => {
  const list = classes.value ?? []
  const filteredByGrade = selectedGrade.value !== 'all' && selectedGrade.value !== 'general'
    ? list.filter(c => c.grade === selectedGrade.value)
    : list

  const opts = [{ value: 'all', label: 'All Groups' }]
  for (const cls of filteredByGrade) {
    opts.push({ value: cls.id, label: formatClassLabel(cls) })
  }
  if (list.length > 0) {
    opts.push({ value: 'unassigned', label: 'Grade-Wide / General' })
  }
  return opts
})

const hasActiveFilter = computed(() =>
  Boolean(search.value.trim())
  || selectedCategory.value !== 'all'
  || selectedGrade.value !== 'all'
  || selectedYear.value !== 'all'
  || selectedVisibility.value !== 'all'
  || selectedClass.value !== 'all',
)

const isSearching = computed(() => Boolean(search.value.trim()))

const filteredFolders = computed(() => {
  const list = folders.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((folder) => {
    const folderGrade = folder.grade || folder.classInfo?.grade || null
    const folderYear = normalizeAcademicYear(folder.academic_year)

    const matchesGrade = selectedGrade.value === 'all'
      ? true
      : selectedGrade.value === 'general'
        ? !folderGrade && !folder.class_id
        : folderGrade === selectedGrade.value

    const matchesYear = selectedYear.value === 'all' || folderYear === selectedYear.value
    const matchesVis = selectedVisibility.value === 'all'
      ? true
      : selectedVisibility.value === 'public'
        ? folder.is_public
        : !folder.is_public

    const matchesClass = selectedClass.value === 'all'
      ? true
      : selectedClass.value === 'unassigned'
        ? !folder.class_id
        : folder.class_id === selectedClass.value

    const pathLabel = (folderPathMap.value.get(folder.id) || folder.name).toLowerCase()
    const matchesQuery = !q
      || folder.name.toLowerCase().includes(q)
      || pathLabel.includes(q)
      || (folderGrade || '').toLowerCase().includes(q)
      || folderYear.toLowerCase().includes(q)

    return matchesGrade && matchesYear && matchesVis && matchesClass && matchesQuery
  })
})

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((doc) => {
    const docGrade = doc.grade || doc.classInfo?.grade || null
    const docYear = normalizeAcademicYear(doc.academic_year)

    const matchesGrade = selectedGrade.value === 'all'
      ? true
      : selectedGrade.value === 'general'
        ? !docGrade && !doc.class_id
        : docGrade === selectedGrade.value

    const matchesYear = selectedYear.value === 'all' || docYear === selectedYear.value
    const matchesVis = selectedVisibility.value === 'all'
      ? true
      : selectedVisibility.value === 'public'
        ? doc.is_public
        : !doc.is_public

    const matchesCat = selectedCategory.value === 'all' || doc.category === selectedCategory.value
    const matchesClass = selectedClass.value === 'all'
      ? true
      : selectedClass.value === 'unassigned'
        ? !doc.class_id
        : doc.class_id === selectedClass.value

    const folderLabel = doc.folder_id ? (folderPathMap.value.get(doc.folder_id) || '').toLowerCase() : ''
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || folderLabel.includes(q)
      || (docGrade || '').toLowerCase().includes(q)
      || docYear.toLowerCase().includes(q)
      || (doc.classInfo?.subject || '').toLowerCase().includes(q)
      || (doc.classInfo?.group_name || '').toLowerCase().includes(q)
      || (doc.classInfo?.teacher_name || '').toLowerCase().includes(q)

    return matchesGrade && matchesYear && matchesVis && matchesCat && matchesClass && matchesQuery
  })
})

const visibleFolderIdSet = computed(() => new Set(filteredFolders.value.map(f => f.id)))

watch([selectedGrade, selectedYear, selectedVisibility, selectedClass], () => {
  if (currentFolderId.value && !visibleFolderIdSet.value.has(currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const displayedFolders = computed(() => {
  if (isSearching.value)
    return filteredFolders.value

  if (!currentFolderId.value) {
    return filteredFolders.value.filter(f => !f.parent_id || !visibleFolderIdSet.value.has(f.parent_id))
  }
  return filteredFolders.value.filter(f => f.parent_id === currentFolderId.value)
})

const displayedDocuments = computed(() => {
  if (isSearching.value)
    return filteredDocuments.value

  if (!currentFolderId.value) {
    return filteredDocuments.value.filter(d => !d.folder_id || !visibleFolderIdSet.value.has(d.folder_id))
  }
  return filteredDocuments.value.filter(d => d.folder_id === currentFolderId.value)
})

const groupedByYear = computed(() => {
  const groups = new Map<string, DocumentDTO[]>()
  for (const doc of displayedDocuments.value) {
    const key = normalizeAcademicYear(doc.academic_year) || 'Unassigned Year'
    const existing = groups.get(key)
    if (existing)
      existing.push(doc)
    else
      groups.set(key, [doc])
  }

  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === 'Unassigned Year')
        return 1
      if (b === 'Unassigned Year')
        return -1
      return b.localeCompare(a)
    })
    .map(([year, docs]) => ({
      year,
      isCurrent: year === normalizeAcademicYear(settings.value.academic_year),
      docs,
    }))
})

function openFolder(folderId: string | null) {
  currentFolderId.value = folderId
}

function goBackFolder() {
  if (!currentFolder.value) {
    currentFolderId.value = null
    return
  }
  currentFolderId.value = currentFolder.value.parent_id ?? null
}

function openCreateFolder() {
  editingFolder.value = null
  showFolderDialog.value = true
}

function openEditFolder(folder: DocumentFolderDTO) {
  editingFolder.value = folder
  showFolderDialog.value = true
}

function openUploadFor(year: string | null = null) {
  uploadPrefillYear.value = year && year !== 'Unassigned Year'
    ? year
    : selectedYear.value !== 'all'
      ? selectedYear.value
      : currentFolder.value?.academic_year || settings.value.academic_year
  showUpload.value = true
}

function clearFilters() {
  search.value = ''
  selectedCategory.value = 'all'
  selectedGrade.value = 'all'
  selectedYear.value = 'all'
  selectedVisibility.value = 'all'
  selectedClass.value = 'all'
}

async function copyPublicLink() {
  if (typeof window === 'undefined')
    return
  const url = `${window.location.origin}/library`
  try {
    await navigator.clipboard.writeText(url)
    toast.success(`Copied ${url}`)
  }
  catch {
    toast.info(`Public Library URL: ${url}`)
  }
}

function requestRemoveFolder(folder: DocumentFolderDTO) {
  deletingFolder.value = folder
}

async function confirmRemoveFolder() {
  const folder = deletingFolder.value
  if (!folder)
    return
  markLocalMutation()
  deletingItem.value = true
  try {
    await $fetch(`/api/document-folders/${folder.id}`, { method: 'DELETE' })
    if (currentFolderId.value === folder.id) {
      currentFolderId.value = folder.parent_id ?? null
    }
    deletingFolder.value = null
    handleDocumentsChanged()
    toast.success(`Deleted folder "${folder.name}" (files moved up safely)`)
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete folder')
  }
  finally {
    deletingItem.value = false
  }
}

function requestRemoveDoc(doc: DocumentDTO) {
  deletingDoc.value = doc
}

async function confirmRemoveDoc() {
  const doc = deletingDoc.value
  if (!doc)
    return
  markLocalMutation()
  deletingItem.value = true
  const snapshot = documents.value ? [...documents.value] : null
  if (documents.value) {
    documents.value = documents.value.filter(d => d.id !== doc.id)
  }
  try {
    await $fetch(`/api/documents/${doc.id}`, { method: 'DELETE' })
    deletingDoc.value = null
    invalidateFetchCache('student-documents')
    invalidateFetchCache('student-document-folders')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('student-classes')
    invalidateFetchCache('admin-summary')
    notifyLiveChange(['documents', 'classes'])
    void refreshFolders()
    toast.success(`Deleted "${doc.title}"`)
  }
  catch (err: any) {
    if (snapshot)
      documents.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete document')
  }
  finally {
    deletingItem.value = false
  }
}

function handleDocumentsChanged() {
  invalidateFetchCache('student-documents')
  invalidateFetchCache('student-document-folders')
  invalidateFetchCache('admin-classes')
  invalidateFetchCache('student-classes')
  invalidateFetchCache('admin-summary')
  notifyLiveChange(['documents', 'classes'])
  void refresh()
  void refreshFolders()
  void refreshClasses()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      title="Documents"
      description="Organize lessons into nested folders by Grade & Academic Year, or publish them to the public library."
    >
      <template #actions>
        <div class="flex flex-wrap items-center gap-2">
          <Button variant="outline" class="pressable" @click="copyPublicLink">
            <Icon name="i-lucide-globe" class="mr-2 size-4 text-primary" />
            {{ t('documents.copyPublicLink') }}
          </Button>
          <Button variant="outline" size="icon" class="pressable" as-child title="Open Public Study Library">
            <NuxtLink to="/library" target="_blank">
              <Icon name="i-lucide-external-link" class="size-4" />
            </NuxtLink>
          </Button>
          <Button variant="outline" class="pressable" @click="openCreateFolder">
            <Icon name="i-lucide-folder-plus" class="mr-2 size-4" />
            {{ t('documents.newFolder') }}
          </Button>
          <Button class="pressable" @click="openUploadFor()">
            <Icon name="i-lucide-upload" class="mr-2 size-4" />
            Upload File
          </Button>
        </div>
      </template>
    </MotionPageHeader>

    <MotionReveal :delay="60" class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-medium text-muted-foreground">Grade:</span>
        <MotionFilterPills v-model="selectedGrade" :options="gradeFilterOptions" />
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-medium text-muted-foreground">{{ t('documents.academicYear') }}:</span>
        <MotionFilterPills v-model="selectedYear" :options="yearFilterOptions" />
        <MotionFilterPills v-model="selectedVisibility" :options="visibilityOptions" />
      </div>

      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            v-model="search"
            placeholder="Search folders & files across all levels..."
            class="sm:w-72"
          />
          <Select v-if="(classes?.length ?? 0) > 0" v-model="selectedClass">
            <SelectTrigger class="sm:w-56">
              <SelectValue placeholder="All Groups" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="opt in classFilterOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <Button
            v-if="hasActiveFilter"
            type="button"
            variant="ghost"
            size="sm"
            class="pressable justify-start sm:justify-center"
            @click="clearFilters"
          >
            Clear filters
          </Button>
        </div>
        <MotionFilterPills v-model="selectedCategory" :options="categoryOptions" />
      </div>
    </MotionReveal>

    <!-- Breadcrumb Bar when inside a folder -->
    <MotionReveal :delay="80">
      <Transition name="fade-swap" mode="out-in">
        <div
          v-if="currentFolder && !isSearching"
          :key="currentFolder.id"
          class="motion-card flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2"
        >
          <div class="flex flex-wrap items-center gap-1.5 text-sm">
            <Button variant="ghost" size="sm" class="pressable h-8 px-2" @click="goBackFolder">
              <Icon name="i-lucide-arrow-left" class="mr-1 size-4" />
              {{ t('documents.back') }}
            </Button>
            <span class="text-muted-foreground">|</span>
            <button
              type="button"
              class="pressable motion-pill rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              @click="openFolder(null)"
            >
              {{ t('documents.allFolders') }}
            </button>
            <template v-for="(crumb, idx) in breadcrumbPath" :key="crumb.id">
              <Icon name="i-lucide-chevron-right" class="size-3.5 text-muted-foreground" />
              <button
                type="button"
                class="pressable motion-pill rounded px-1.5 py-0.5 text-xs font-medium transition-colors"
                :class="idx === breadcrumbPath.length - 1 ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
                @click="openFolder(crumb.id)"
              >
                {{ crumb.name }}
              </button>
            </template>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge v-if="currentFolder.is_public" variant="default" class="text-[11px]">
              <Icon name="i-lucide-globe" class="mr-1 size-3" />
              {{ t('documents.public') }}
            </Badge>
            <Badge v-if="currentFolder.grade" variant="outline" class="text-[11px]">
              {{ currentFolder.grade }}
            </Badge>
            <Badge v-if="currentFolder.academic_year" variant="outline" class="font-mono text-[11px]">
              {{ currentFolder.academic_year }}
            </Badge>
            <Button variant="ghost" size="sm" class="pressable h-7 px-2 text-xs" @click="openEditFolder(currentFolder)">
              <Icon name="i-lucide-pencil" class="mr-1 size-3" />
              Edit Folder
            </Button>
          </div>
        </div>
      </Transition>
    </MotionReveal>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load documents</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <MotionReveal :delay="100" class="space-y-6">
      <Transition name="tab-swap" mode="out-in">
        <MotionCardSkeleton v-if="(pending && !documents) || (pendingFolders && !folders)" key="loading" :count="3" />

        <TransitionGroup
          v-else
          :key="`${currentFolderId ?? 'root'}-${isSearching ? 'search' : 'browse'}`"
          name="list"
          tag="div"
          class="space-y-6"
        >
          <!-- Subfolders Grid -->
          <section v-if="displayedFolders.length > 0" key="folders-section" class="space-y-3">
            <div class="flex items-center gap-2">
              <Icon name="i-lucide-folder" class="size-4 text-primary" />
              <h2 class="text-sm font-semibold tracking-wide uppercase">
                {{ isSearching ? 'Matching Folders' : (currentFolder ? 'Subfolders' : 'Folders') }}
              </h2>
              <span class="text-xs text-muted-foreground tabular-nums">
                · {{ displayedFolders.length }}
              </span>
            </div>

            <TransitionGroup name="list" tag="div" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Card
                v-for="folder in displayedFolders"
                :key="folder.id"
                class="motion-card pressable group cursor-pointer transition-colors hover:border-primary/40"
                @click="openFolder(folder.id)"
              >
                <CardContent class="flex items-start justify-between gap-2 p-4">
                  <div class="flex min-w-0 items-start gap-3">
                    <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon :name="folder.is_public ? 'i-lucide-folder-heart' : 'i-lucide-folder'" class="size-5" />
                    </div>
                    <div class="min-w-0 space-y-1">
                      <p class="truncate font-semibold leading-snug group-hover:text-primary">
                        {{ folder.name }}
                      </p>
                      <p v-if="isSearching && folder.parent_id" class="truncate text-[11px] text-muted-foreground">
                        {{ folderPathMap.get(folder.id) }}
                      </p>
                      <div class="flex flex-wrap items-center gap-1">
                        <Badge v-if="folder.is_public" variant="default" class="text-[10px]">
                          {{ t('documents.public') }}
                        </Badge>
                        <Badge v-if="folder.grade" variant="outline" class="text-[10px]">
                          {{ folder.grade }}
                        </Badge>
                        <Badge v-if="folder.academic_year" variant="outline" class="font-mono text-[10px]">
                          {{ folder.academic_year }}
                        </Badge>
                      </div>
                      <p class="text-xs text-muted-foreground tabular-nums">
                        {{ folder.subfolderCount > 0 ? `${folder.subfolderCount} folder(s) · ` : '' }}{{ folder.documentCount }} file(s)
                      </p>
                    </div>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        class="size-8 shrink-0 text-muted-foreground"
                        aria-label="Folder actions"
                        @click.stop
                      >
                        <Icon name="i-lucide-more-horizontal" class="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" @click.stop>
                      <DropdownMenuItem @click="openFolder(folder.id)">
                        <Icon name="i-lucide-folder-open" class="mr-2 size-4" />
                        {{ t('documents.openFolder') }}
                      </DropdownMenuItem>
                      <DropdownMenuItem @click="openEditFolder(folder)">
                        <Icon name="i-lucide-pencil" class="mr-2 size-4" />
                        Edit / Move
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem class="text-destructive focus:text-destructive" @click="requestRemoveFolder(folder)">
                        <Icon name="i-lucide-trash-2" class="mr-2 size-4" />
                        Delete Folder
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </CardContent>
              </Card>
            </TransitionGroup>
          </section>

          <!-- Empty State (only when both folders and files are empty in current view) -->
          <MotionEmptyState
            v-if="displayedFolders.length === 0 && groupedByYear.length === 0"
            key="empty-state"
            illustration="empty-docs"
            card
            :description="hasActiveFilter ? 'No folders or documents match your filter.' : (currentFolder ? 'This folder is empty yet.' : 'No folders or documents uploaded yet.')"
          >
            <template v-if="!hasActiveFilter" #action>
              <div class="flex flex-wrap justify-center gap-2">
                <Button variant="outline" class="pressable" @click="openCreateFolder">
                  <Icon name="i-lucide-folder-plus" class="mr-2 size-4" />
                  {{ t('documents.newFolder') }}
                </Button>
                <Button class="pressable" @click="openUploadFor()">
                  <Icon name="i-lucide-upload" class="mr-2 size-4" />
                  Upload File
                </Button>
              </div>
            </template>
          </MotionEmptyState>

          <!-- Files grouped by Academic Year -->
          <section
            v-for="group in groupedByYear"
            :key="group.year"
            class="space-y-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Icon name="i-lucide-calendar" class="size-4 text-primary" />
                <h2 class="text-sm font-semibold tracking-wide uppercase">
                  {{ group.year }}
                </h2>
                <Badge v-if="group.isCurrent" variant="default" class="text-[11px]">
                  {{ t('documents.currentYear') }}
                </Badge>
                <Badge v-else-if="group.year !== 'Unassigned Year'" variant="outline" class="text-[11px]">
                  {{ t('documents.pastYear') }}
                </Badge>
                <span class="text-xs text-muted-foreground tabular-nums">
                  · {{ group.docs.length }} file(s)
                </span>
              </div>
              <Button
                v-if="group.year !== 'Unassigned Year'"
                variant="ghost"
                size="sm"
                class="pressable h-8 text-xs"
                @click="openUploadFor(group.year)"
              >
                <Icon name="i-lucide-plus" class="mr-1.5 size-3.5" />
                Upload to {{ group.year }}
              </Button>
            </div>

            <!-- Mobile cards -->
            <TransitionGroup
              name="list"
              tag="div"
              class="flex flex-col gap-3 md:hidden"
            >
              <Card v-for="doc in group.docs" :key="doc.id" class="motion-card">
                <CardContent class="space-y-3 p-4">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex min-w-0 items-start gap-2.5">
                      <Icon :name="documentFileIcon(doc.mime_type, doc.title)" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <div class="min-w-0">
                        <p class="truncate font-medium leading-snug">
                          {{ doc.title }}
                        </p>
                        <p v-if="doc.description" class="text-xs text-muted-foreground">
                          {{ doc.description }}
                        </p>
                        <p v-if="isSearching && doc.folder_id" class="mt-0.5 text-xs text-primary">
                          📁 {{ folderPathMap.get(doc.folder_id) }}
                        </p>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {{ formatDate(doc.created_at) }} · {{ formatBytes(doc.size_bytes) }}
                        </p>
                      </div>
                    </div>
                    <div class="flex flex-wrap justify-end gap-1">
                      <Badge v-if="doc.is_public" variant="default" class="shrink-0">
                        {{ t('documents.public') }}
                      </Badge>
                      <Badge v-if="doc.grade" variant="outline" class="shrink-0">
                        {{ doc.grade }}
                      </Badge>
                      <Badge v-if="doc.academic_year" variant="outline" class="shrink-0 font-mono text-[11px]">
                        {{ doc.academic_year }}
                      </Badge>
                      <Badge variant="secondary" class="shrink-0">
                        {{ documentCategoryLabel(doc.category) }}
                      </Badge>
                    </div>
                  </div>
                  <p v-if="doc.classInfo" class="text-xs text-muted-foreground">
                    {{ formatClassLabel(doc.classInfo) }} · {{ doc.classInfo.teacher_name }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" class="pressable" as-child>
                      <a
                        :href="`/api/documents/${doc.id}/download?redirect=1&inline=1`"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        View
                      </a>
                    </Button>
                    <Button variant="outline" size="sm" class="pressable flex-1" as-child>
                      <a :href="`/api/documents/${doc.id}/download?redirect=1`">
                        Download
                      </a>
                    </Button>
                    <Button variant="ghost" size="sm" class="pressable" @click="editingDoc = doc">
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" class="pressable text-destructive" @click="requestRemoveDoc(doc)">
                      Delete
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </TransitionGroup>

            <!-- Desktop table -->
            <Card class="motion-card hidden overflow-hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Grade &amp; Visibility</TableHead>
                    <TableHead>{{ t('documents.academicYear') }}</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Uploaded</TableHead>
                    <TableHead class="text-right">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TransitionGroup
                  tag="tbody"
                  name="list"
                  data-slot="table-body"
                  class="[&_tr:last-child]:border-0"
                >
                  <TableRow v-for="doc in group.docs" :key="doc.id" class="motion-row">
                    <TableCell>
                      <div class="flex items-start gap-2.5">
                        <Icon :name="documentFileIcon(doc.mime_type, doc.title)" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <div>
                          <p class="font-medium leading-snug">
                            {{ doc.title }}
                          </p>
                          <p v-if="doc.description" class="text-xs text-muted-foreground">
                            {{ doc.description }}
                          </p>
                          <button
                            v-if="isSearching && doc.folder_id"
                            type="button"
                            class="mt-0.5 text-xs text-primary hover:underline"
                            @click="search = ''; openFolder(doc.folder_id)"
                          >
                            📁 {{ folderPathMap.get(doc.folder_id) }}
                          </button>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div class="space-y-0.5">
                        <div class="flex flex-wrap items-center gap-1">
                          <Badge v-if="doc.is_public" variant="default">
                            {{ t('documents.public') }}
                          </Badge>
                          <Badge v-if="doc.grade" variant="outline">
                            {{ doc.grade }}
                          </Badge>
                          <span v-else-if="!doc.is_public" class="text-xs text-muted-foreground">General</span>
                        </div>
                        <p v-if="doc.classInfo" class="text-xs text-muted-foreground">
                          {{ formatClassLabel(doc.classInfo) }}
                        </p>
                        <p v-else-if="doc.grade && !doc.is_public" class="text-xs text-muted-foreground">
                          {{ t('documents.allGroupsInGrade') }}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge v-if="doc.academic_year" variant="outline" class="font-mono text-xs">
                        {{ doc.academic_year }}
                      </Badge>
                      <span v-else class="text-xs text-muted-foreground">—</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {{ documentCategoryLabel(doc.category) }}
                      </Badge>
                    </TableCell>
                    <TableCell>{{ formatBytes(doc.size_bytes) }}</TableCell>
                    <TableCell>{{ formatDate(doc.created_at) }}</TableCell>
                    <TableCell class="text-right">
                      <div class="flex flex-wrap justify-end gap-1.5">
                        <Button variant="ghost" size="sm" class="pressable" as-child>
                          <a
                            :href="`/api/documents/${doc.id}/download?redirect=1&inline=1`"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View
                          </a>
                        </Button>
                        <Button variant="outline" size="sm" class="pressable" as-child>
                          <a :href="`/api/documents/${doc.id}/download?redirect=1`">
                            Download
                          </a>
                        </Button>
                        <Button variant="ghost" size="sm" class="pressable" @click="editingDoc = doc">
                          Edit
                        </Button>
                        <Button variant="ghost" size="sm" class="pressable text-destructive" @click="requestRemoveDoc(doc)">
                          Delete
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                </TransitionGroup>
              </Table>
            </Card>
          </section>
        </TransitionGroup>
      </Transition>
    </MotionReveal>

    <ContentDocumentFolderDialog
      v-model:open="showFolderDialog"
      :folder="editingFolder"
      :folders="folders ?? []"
      :classes="classes ?? []"
      :default-parent-id="currentFolderId"
      :default-grade="selectedGrade !== 'all' && selectedGrade !== 'general' ? selectedGrade : null"
      :default-academic-year="selectedYear !== 'all' ? selectedYear : settings.academic_year"
      :default-is-public="selectedVisibility === 'public'"
      @saved="handleDocumentsChanged()"
    />
    <ContentDocumentUploadDialog
      v-model:open="showUpload"
      :classes="classes ?? []"
      :folders="folders ?? []"
      :default-class-id="selectedClass !== 'all' && selectedClass !== 'unassigned' ? selectedClass : null"
      :default-grade="selectedGrade !== 'all' && selectedGrade !== 'general' ? selectedGrade : null"
      :default-academic-year="uploadPrefillYear"
      :default-folder-id="currentFolderId"
      :default-is-public="currentFolder?.is_public || selectedVisibility === 'public'"
      @uploaded="handleDocumentsChanged()"
    />
    <ContentDocumentEditDialog
      :document="editingDoc"
      :classes="classes ?? []"
      :folders="folders ?? []"
      @close="editingDoc = null"
      @updated="handleDocumentsChanged()"
    />

    <Dialog :open="Boolean(deletingFolder)" @update:open="val => { if (!val && !deletingItem) deletingFolder = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete Folder "{{ deletingFolder?.name }}"?</DialogTitle>
          <DialogDescription>
            Removing this folder will NOT delete its study files — any files or subfolders inside will move up safely to its parent level.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deletingItem" @click="deletingFolder = null">
            {{ t('common.cancel') }}
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deletingItem" @click="confirmRemoveFolder">
            {{ deletingItem ? 'Deleting...' : 'Delete Folder' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(deletingDoc)" @update:open="val => { if (!val && !deletingItem) deletingDoc = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete Document?</DialogTitle>
          <DialogDescription>
            Permanently delete <strong>{{ deletingDoc?.title }}</strong> ({{ formatBytes(deletingDoc?.size_bytes) }}) from storage? Students will immediately lose access to download it.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="deletingItem" @click="deletingDoc = null">
            {{ t('common.cancel') }}
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="deletingItem" @click="confirmRemoveDoc">
            {{ deletingItem ? 'Deleting...' : 'Delete File' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
