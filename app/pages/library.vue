<script setup lang="ts">
import type { DocumentDTO, PublicLibraryDTO } from '#shared/types/domain'
import { CLASS_GRADES, DOCUMENT_CATEGORIES, normalizeAcademicYear } from '#shared/constants/content'
import { buildFolderPathMap, getFolderBreadcrumb } from '~/utils/documentFolders'

definePageMeta({
  layout: 'blank',
})

const { t, locale, toggleLocale } = useLocale()
const { formatBytes, formatDate, documentFileIcon, documentCategoryLabel } = useFormatters()

const { data: library, pending, error, refresh } = useFetch<PublicLibraryDTO>('/api/public/documents', {
  key: 'public-library',
})

const search = ref('')
const selectedGrade = ref('all')
const selectedYear = ref('all')
const selectedCategory = ref('all')
const currentFolderId = ref<string | null>(null)

const folders = computed(() => library.value?.folders ?? [])
const documents = computed(() => library.value?.documents ?? [])
const currentAcademicYear = computed(() => normalizeAcademicYear(library.value?.academicYear) || '')

watch(folders, (list) => {
  if (currentFolderId.value && !list.some(f => f.id === currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const folderPathMap = computed(() => buildFolderPathMap(folders.value))
const breadcrumbPath = computed(() => getFolderBreadcrumb(folders.value, currentFolderId.value))
const currentFolder = computed(() => breadcrumbPath.value[breadcrumbPath.value.length - 1] ?? null)
const isSearching = computed(() => Boolean(search.value.trim()))

const gradeOptions = computed(() => [
  { value: 'all', label: t('common.allGrades') },
  ...CLASS_GRADES.map(g => ({ value: g.value, label: g.label })),
  { value: 'general', label: 'General' },
])

const yearOptions = computed(() => {
  const yearSet = new Set<string>()
  for (const doc of documents.value) {
    const yr = normalizeAcademicYear(doc.academic_year)
    if (yr)
      yearSet.add(yr)
  }
  for (const folder of folders.value) {
    const yr = normalizeAcademicYear(folder.academic_year)
    if (yr)
      yearSet.add(yr)
  }
  const sorted = [...yearSet].sort((a, b) => b.localeCompare(a))
  return [
    { value: 'all', label: t('documents.allYears') },
    ...sorted.map(yr => ({
      value: yr,
      label: yr === currentAcademicYear.value ? `${yr} · ${t('documents.currentYear')}` : yr,
    })),
  ]
})

const categoryOptions = computed(() => [
  { value: 'all', label: t('common.all') },
  ...DOCUMENT_CATEGORIES.map(c => ({ value: c.value, label: c.label })),
])

const filteredFolders = computed(() => {
  const q = search.value.trim().toLowerCase()
  return folders.value.filter((folder) => {
    const folderGrade = folder.grade || null
    const folderYear = normalizeAcademicYear(folder.academic_year)

    const matchesGrade = selectedGrade.value === 'all'
      ? true
      : selectedGrade.value === 'general'
        ? !folderGrade
        : folderGrade === selectedGrade.value

    const matchesYear = selectedYear.value === 'all' || folderYear === selectedYear.value
    const pathLabel = (folderPathMap.value.get(folder.id) || folder.name).toLowerCase()
    const matchesQuery = !q
      || folder.name.toLowerCase().includes(q)
      || pathLabel.includes(q)
      || (folderGrade || '').toLowerCase().includes(q)
      || folderYear.toLowerCase().includes(q)

    return matchesGrade && matchesYear && matchesQuery
  })
})

const filteredDocuments = computed(() => {
  const q = search.value.trim().toLowerCase()
  return documents.value.filter((doc) => {
    const docGrade = doc.grade || null
    const docYear = normalizeAcademicYear(doc.academic_year)

    const matchesGrade = selectedGrade.value === 'all'
      ? true
      : selectedGrade.value === 'general'
        ? !docGrade
        : docGrade === selectedGrade.value

    const matchesYear = selectedYear.value === 'all' || docYear === selectedYear.value
    const matchesCat = selectedCategory.value === 'all' || doc.category === selectedCategory.value
    const folderLabel = doc.folder_id ? (folderPathMap.value.get(doc.folder_id) || '').toLowerCase() : ''
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || folderLabel.includes(q)
      || (docGrade || '').toLowerCase().includes(q)
      || docYear.toLowerCase().includes(q)

    return matchesGrade && matchesYear && matchesCat && matchesQuery
  })
})

const visibleFolderIdSet = computed(() => new Set(filteredFolders.value.map(f => f.id)))

watch([selectedGrade, selectedYear], () => {
  if (currentFolderId.value && !visibleFolderIdSet.value.has(currentFolderId.value)) {
    currentFolderId.value = null
  }
})

const displayedFolders = computed(() => {
  if (isSearching.value)
    return filteredFolders.value
  if (!currentFolderId.value)
    return filteredFolders.value.filter(f => !f.parent_id || !visibleFolderIdSet.value.has(f.parent_id))
  return filteredFolders.value.filter(f => f.parent_id === currentFolderId.value)
})

const displayedDocuments = computed(() => {
  if (isSearching.value)
    return filteredDocuments.value
  if (!currentFolderId.value)
    return filteredDocuments.value.filter(d => !d.folder_id || !visibleFolderIdSet.value.has(d.folder_id))
  return filteredDocuments.value.filter(d => d.folder_id === currentFolderId.value)
})

const groupedByYear = computed(() => {
  const groups = new Map<string, DocumentDTO[]>()
  for (const doc of displayedDocuments.value) {
    const key = normalizeAcademicYear(doc.academic_year) || 'Other'
    const existing = groups.get(key)
    if (existing)
      existing.push(doc)
    else
      groups.set(key, [doc])
  }

  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === 'Other')
        return 1
      if (b === 'Other')
        return -1
      return b.localeCompare(a)
    })
    .map(([year, docs]) => ({
      year,
      isCurrent: Boolean(currentAcademicYear.value) && year === currentAcademicYear.value,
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
</script>

<template>
  <div class="min-h-svh bg-muted/20">
    <header class="sticky top-0 z-20 border-b bg-background/90 backdrop-blur-md">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <div class="flex min-w-0 items-center gap-3">
          <img
            v-if="library?.logoUrl"
            :src="library.logoUrl"
            alt="School logo"
            class="size-9 shrink-0 rounded-xl border object-cover"
          >
          <div v-else class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon name="i-lucide-book-open" class="size-5" />
          </div>
          <div class="min-w-0">
            <h1 class="truncate text-base font-semibold leading-tight">
              {{ library?.schoolName || 'Class Manager' }}
            </h1>
            <p class="truncate text-xs text-muted-foreground">
              {{ t('documents.publicLibrary') }}
            </p>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            class="pressable h-9 px-2.5 text-xs"
            @click="toggleLocale"
          >
            <Icon name="i-lucide-languages" class="mr-1.5 size-3.5 text-primary" />
            {{ locale === 'en' ? 'EN / ខ្មែរ' : 'ខ្មែរ / EN' }}
          </Button>
          <Button size="sm" class="pressable h-9" as-child>
            <NuxtLink to="/login">
              <Icon name="i-lucide-log-in" class="mr-1.5 size-4" />
              Sign In
            </NuxtLink>
          </Button>
        </div>
      </div>
    </header>

    <main class="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
      <MotionReveal class="space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <MotionFilterPills v-model="selectedGrade" :options="gradeOptions" button-class="min-h-9" />
        </div>
        <div v-if="yearOptions.length > 2" class="flex flex-wrap items-center gap-2">
          <MotionFilterPills v-model="selectedYear" :options="yearOptions" button-class="min-h-9" />
        </div>
        <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <Input
            v-model="search"
            placeholder="Search public folders, handouts, or years..."
            class="h-11 sm:max-w-sm"
          />
          <MotionFilterPills v-model="selectedCategory" :options="categoryOptions" button-class="min-h-9" />
        </div>
      </MotionReveal>

      <Transition name="fade-swap" mode="out-in">
        <div
          v-if="currentFolder && !isSearching"
          :key="currentFolder.id"
          class="motion-card flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" class="pressable min-h-10 px-2.5" @click="goBackFolder">
              <Icon name="i-lucide-arrow-left" class="mr-1.5 size-4" />
              {{ t('documents.back') }}
            </Button>
            <span class="text-muted-foreground">|</span>
            <button
              type="button"
              class="pressable motion-pill rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              @click="openFolder(null)"
            >
              {{ t('documents.allFolders') }}
            </button>
            <template v-for="(crumb, idx) in breadcrumbPath" :key="crumb.id">
              <Icon name="i-lucide-chevron-right" class="size-3.5 text-muted-foreground" />
              <button
                type="button"
                class="pressable motion-pill rounded px-2 py-1 text-xs font-medium transition-colors"
                :class="idx === breadcrumbPath.length - 1 ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
                @click="openFolder(crumb.id)"
              >
                {{ crumb.name }}
              </button>
            </template>
          </div>
          <div class="flex flex-wrap items-center gap-1">
            <Badge v-if="currentFolder.grade" variant="outline" class="text-[10px]">
              {{ currentFolder.grade }}
            </Badge>
            <Badge v-if="currentFolder.academic_year" variant="outline" class="font-mono text-[10px]">
              {{ currentFolder.academic_year }}
            </Badge>
          </div>
        </div>
      </Transition>

      <Alert v-if="error" variant="destructive">
        <Icon name="i-lucide-alert-circle" class="size-4" />
        <AlertTitle>Failed to load public library</AlertTitle>
        <AlertDescription class="flex items-center justify-between gap-2">
          <span>{{ error.message }}</span>
          <Button size="sm" variant="outline" class="pressable" @click="refresh()">
            {{ t('common.retry') }}
          </Button>
        </AlertDescription>
      </Alert>

      <Transition name="tab-swap" mode="out-in">
        <MotionCardSkeleton v-if="pending && !library" key="loading" :count="3" />

        <TransitionGroup
          v-else
          :key="`${currentFolderId ?? 'root'}-${isSearching ? 'search' : 'browse'}`"
          name="list"
          tag="div"
          class="space-y-6"
        >
          <section v-if="displayedFolders.length > 0" key="folders-section" class="space-y-3">
            <div class="flex items-center gap-2">
              <Icon name="i-lucide-folder" class="size-4 text-primary" />
              <h2 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {{ isSearching ? 'Matching Folders' : (currentFolder ? 'Subfolders' : 'Folders') }}
              </h2>
              <span class="text-xs text-muted-foreground tabular-nums">
                · {{ displayedFolders.length }}
              </span>
            </div>

            <TransitionGroup name="list" tag="div" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <button
                v-for="folder in displayedFolders"
                :key="folder.id"
                type="button"
                class="group text-left"
                @click="openFolder(folder.id)"
              >
                <Card class="motion-card pressable h-full transition-colors hover:border-primary/40">
                  <CardContent class="flex items-center justify-between gap-3 p-4">
                    <div class="flex min-w-0 items-center gap-3">
                      <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon name="i-lucide-folder-heart" class="size-5" />
                      </div>
                      <div class="min-w-0 space-y-1">
                        <p class="truncate font-semibold leading-snug">
                          {{ folder.name }}
                        </p>
                        <p v-if="isSearching && folder.parent_id" class="truncate text-[11px] text-muted-foreground">
                          {{ folderPathMap.get(folder.id) }}
                        </p>
                        <div class="flex flex-wrap items-center gap-1">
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
                    <Icon name="i-lucide-chevron-right" class="motion-icon-nudge size-4 shrink-0 text-muted-foreground" />
                  </CardContent>
                </Card>
              </button>
            </TransitionGroup>
          </section>

          <MotionEmptyState
            v-if="displayedFolders.length === 0 && groupedByYear.length === 0"
            key="empty-state"
            illustration="empty-docs"
            card
            :description="search || selectedGrade !== 'all' || selectedYear !== 'all' || selectedCategory !== 'all' ? 'No public documents match your filter.' : (currentFolder ? 'This folder has no public files yet.' : 'No public study documents have been shared yet.')"
          />

          <section
            v-for="group in groupedByYear"
            :key="group.year"
            class="space-y-3"
          >
            <div class="flex items-center gap-2">
              <Icon name="i-lucide-calendar" class="size-4 text-primary" />
              <h2 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {{ group.year }}
              </h2>
              <Badge v-if="group.isCurrent" variant="default" class="text-[10px]">
                {{ t('documents.currentYear') }}
              </Badge>
              <Badge v-else-if="group.year !== 'Other'" variant="outline" class="text-[10px]">
                {{ t('documents.pastYear') }}
              </Badge>
              <span class="text-xs text-muted-foreground tabular-nums">
                · {{ group.docs.length }}
              </span>
            </div>

            <TransitionGroup name="list" tag="div" class="flex flex-col gap-3">
              <Card v-for="doc in group.docs" :key="doc.id" class="motion-card">
                <CardContent class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div class="flex items-start gap-3">
                    <Icon :name="documentFileIcon(doc.mime_type, doc.title)" class="mt-1 size-5 shrink-0 text-primary" />
                    <div class="space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <p class="font-medium leading-snug">
                          {{ doc.title }}
                        </p>
                        <Badge v-if="doc.grade" variant="outline" class="text-xs">
                          {{ doc.grade }}
                        </Badge>
                        <Badge v-if="doc.academic_year" variant="outline" class="font-mono text-[11px]">
                          {{ doc.academic_year }}
                        </Badge>
                        <Badge variant="secondary" class="text-xs">
                          {{ documentCategoryLabel(doc.category) }}
                        </Badge>
                      </div>
                      <p v-if="isSearching && doc.folder_id" class="text-xs text-primary">
                        📁 {{ folderPathMap.get(doc.folder_id) }}
                      </p>
                      <p v-if="doc.description" class="text-sm text-muted-foreground">
                        {{ doc.description }}
                      </p>
                      <p class="text-xs text-muted-foreground">
                        {{ formatDate(doc.created_at) }} · {{ formatBytes(doc.size_bytes) }}
                      </p>
                    </div>
                  </div>
                  <div class="flex flex-wrap gap-2 sm:shrink-0">
                    <Button
                      variant="outline"
                      class="pressable min-h-11 flex-1 sm:flex-initial sm:px-4"
                      as-child
                    >
                      <a
                        :href="`/api/public/documents/${doc.id}/download?redirect=1&inline=1`"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Icon name="i-lucide-eye" class="mr-2 size-4" />
                        {{ t('common.view') }}
                      </a>
                    </Button>
                    <Button
                      class="pressable min-h-11 flex-1 sm:flex-initial sm:px-5"
                      as-child
                    >
                      <a :href="`/api/public/documents/${doc.id}/download?redirect=1`">
                        <Icon name="i-lucide-download" class="mr-2 size-4" />
                        {{ t('common.download') }}
                      </a>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </TransitionGroup>
          </section>
        </TransitionGroup>
      </Transition>
    </main>
  </div>
</template>
