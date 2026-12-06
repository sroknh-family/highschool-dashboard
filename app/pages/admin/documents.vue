<script setup lang="ts">
import type { ClassDTO, DocumentDTO } from '#shared/types/domain'
import { DOCUMENT_CATEGORIES } from '#shared/constants/content'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const { formatBytes, formatDate, formatPrice, documentFileIcon, documentCategoryLabel } = useFormatters()

const search = ref('')
const selectedCategory = ref('all')
const selectedClass = ref(typeof route.query.classId === 'string' && route.query.classId ? route.query.classId : 'all')
const showUpload = ref(false)
const editingDoc = ref<DocumentDTO | null>(null)
const categoryOptions = computed(() => [
  { value: 'all', label: 'All Types' },
  ...DOCUMENT_CATEGORIES.map(c => ({ value: c.value, label: c.label })),
])

const { data: documents, pending, error, refresh } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'admin-documents',
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['documents', 'classes'], () => {
  void refresh()
  void refreshClasses()
})

watch(() => route.query.classId, (val) => {
  selectedClass.value = typeof val === 'string' && val ? val : 'all'
})

const classFilterOptions = computed(() => {
  const list = classes.value ?? []
  const opts = [{ value: 'all', label: 'All Classes' }]
  for (const cls of list) {
    opts.push({ value: cls.id, label: cls.subject })
  }
  if (list.length > 0) {
    opts.push({ value: 'unassigned', label: 'General (No Class)' })
  }
  return opts
})

const hasActiveFilter = computed(() =>
  Boolean(search.value.trim()) || selectedCategory.value !== 'all' || selectedClass.value !== 'all',
)

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((doc) => {
    const matchesCat = selectedCategory.value === 'all' || doc.category === selectedCategory.value
    const matchesClass = selectedClass.value === 'all'
      ? true
      : selectedClass.value === 'unassigned'
        ? !doc.class_id
        : doc.class_id === selectedClass.value
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
      || (doc.classInfo?.subject || '').toLowerCase().includes(q)
      || (doc.classInfo?.teacher_name || '').toLowerCase().includes(q)
    return matchesCat && matchesClass && matchesQuery
  })
})

async function removeDoc(doc: DocumentDTO) {
  markLocalMutation()
  const snapshot = documents.value ? [...documents.value] : null
  if (documents.value) {
    documents.value = documents.value.filter(d => d.id !== doc.id)
  }
  try {
    await $fetch(`/api/documents/${doc.id}`, { method: 'DELETE' })
    invalidateFetchCache('student-documents')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('student-classes')
    notifyLiveChange(['documents', 'classes'])
    toast.success(`Deleted "${doc.title}"`)
  }
  catch (err: any) {
    if (snapshot)
      documents.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete document')
  }
}

function handleDocumentsChanged() {
  invalidateFetchCache('student-documents')
  invalidateFetchCache('admin-classes')
  invalidateFetchCache('student-classes')
  notifyLiveChange(['documents', 'classes'])
  void refresh()
  void refreshClasses()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      title="Documents"
      description="Organize study materials by class and category in private storage (max 20 MB)."
    >
      <template #actions>
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/classes">
            <Icon name="i-lucide-book-open" class="mr-2 size-4" />
            Manage Classes
          </NuxtLink>
        </Button>
        <Button class="pressable" @click="showUpload = true">
          <Icon name="i-lucide-upload" class="mr-2 size-4" />
          Upload File
        </Button>
      </template>
    </MotionPageHeader>

    <MotionReveal :delay="60" class="space-y-3">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Input
          v-model="search"
          placeholder="Search documents by title, class, or teacher..."
          class="sm:max-w-sm"
        />
        <MotionFilterPills v-model="selectedCategory" :options="categoryOptions" />
      </div>

      <div v-if="(classes?.length ?? 0) > 0" class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-medium text-muted-foreground">Class:</span>
        <MotionFilterPills v-model="selectedClass" :options="classFilterOptions" />
      </div>
    </MotionReveal>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load documents</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <MotionReveal :delay="100">
      <!-- Mobile cards -->
      <div v-if="pending && !documents" class="space-y-3 md:hidden">
        <Skeleton v-for="i in 3" :key="i" class="h-28 w-full rounded-xl" />
      </div>

      <TransitionGroup
        v-else
        name="list"
        tag="div"
        class="flex flex-col gap-3 md:hidden"
      >
        <Card v-for="doc in filteredDocuments" :key="doc.id" class="motion-card">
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
                  <p class="mt-1 text-xs text-muted-foreground">
                    {{ formatDate(doc.created_at) }} · {{ formatBytes(doc.size_bytes) }}
                  </p>
                </div>
              </div>
              <div class="flex flex-wrap justify-end gap-1">
                <Badge v-if="doc.classInfo" variant="outline" class="shrink-0">
                  {{ doc.classInfo.subject }}
                </Badge>
                <Badge variant="secondary" class="shrink-0">
                  {{ documentCategoryLabel(doc.category) }}
                </Badge>
              </div>
            </div>
            <p v-if="doc.classInfo" class="text-xs text-muted-foreground">
              {{ doc.classInfo.teacher_name }} · {{ doc.classInfo.schedule_time }} · {{ formatPrice(doc.classInfo.price, doc.classInfo.currency) }}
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
              <Button variant="ghost" size="sm" class="pressable text-destructive" @click="removeDoc(doc)">
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>

        <MotionEmptyState
          v-if="filteredDocuments.length === 0"
          key="empty-docs-mobile"
          illustration="empty-docs"
          card
          :description="hasActiveFilter ? 'No documents match your filter.' : 'No documents uploaded yet.'"
        />
      </TransitionGroup>

      <!-- Desktop table -->
      <Card class="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Document</TableHead>
              <TableHead>Class</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Size</TableHead>
              <TableHead>Uploaded</TableHead>
              <TableHead class="text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody v-if="pending && !documents">
            <TableRow>
              <TableCell colspan="6" class="py-8 text-center text-muted-foreground">
                Loading documents...
              </TableCell>
            </TableRow>
          </TableBody>
          <TransitionGroup
            v-else
            tag="tbody"
            name="list"
            data-slot="table-body"
            class="[&_tr:last-child]:border-0"
          >
            <TableRow v-for="doc in filteredDocuments" :key="doc.id">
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
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <div v-if="doc.classInfo" class="space-y-0.5">
                  <Badge variant="outline">
                    {{ doc.classInfo.subject }}
                  </Badge>
                  <p class="text-xs text-muted-foreground">
                    {{ doc.classInfo.teacher_name }} · {{ doc.classInfo.schedule_time }}
                  </p>
                </div>
                <span v-else class="text-xs text-muted-foreground">General</span>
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
                  <Button variant="ghost" size="sm" class="pressable text-destructive" @click="removeDoc(doc)">
                    Delete
                  </Button>
                </div>
              </TableCell>
            </TableRow>
            <TableRow v-if="filteredDocuments.length === 0" key="empty-docs-desktop">
              <TableCell colspan="6">
                <MotionEmptyState
                  illustration="empty-docs"
                  :description="hasActiveFilter ? 'No documents match your filter.' : 'No documents uploaded yet.'"
                />
              </TableCell>
            </TableRow>
          </TransitionGroup>
        </Table>
      </Card>
    </MotionReveal>

    <ContentDocumentUploadDialog
      v-model:open="showUpload"
      :classes="classes ?? []"
      :default-class-id="selectedClass !== 'all' && selectedClass !== 'unassigned' ? selectedClass : null"
      @uploaded="handleDocumentsChanged()"
    />
    <ContentDocumentEditDialog
      :document="editingDoc"
      :classes="classes ?? []"
      @close="editingDoc = null"
      @updated="handleDocumentsChanged()"
    />
  </div>
</template>
