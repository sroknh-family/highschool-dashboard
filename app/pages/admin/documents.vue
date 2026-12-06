<script setup lang="ts">
import type { DocumentDTO } from '#shared/types/domain'
import { DOCUMENT_CATEGORIES } from '#shared/constants/content'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { formatBytes, formatDate, documentFileIcon, documentCategoryLabel } = useFormatters()

const search = ref('')
const selectedCategory = ref('all')
const showUpload = ref(false)
const editingDoc = ref<DocumentDTO | null>(null)

const { data: documents, pending, error, refresh } = useInstantFetch<DocumentDTO[]>('/api/documents', {
  key: 'admin-documents',
})

useLiveTopics(['documents'], () => refresh())

const filteredDocuments = computed(() => {
  const list = documents.value ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((doc) => {
    const matchesCat = selectedCategory.value === 'all' || doc.category === selectedCategory.value
    const matchesQuery = !q
      || doc.title.toLowerCase().includes(q)
      || (doc.description || '').toLowerCase().includes(q)
    return matchesCat && matchesQuery
  })
})

async function removeDoc(doc: DocumentDTO) {
  const snapshot = documents.value ? [...documents.value] : null
  if (documents.value) {
    documents.value = documents.value.filter(d => d.id !== doc.id)
  }
  try {
    await $fetch(`/api/documents/${doc.id}`, { method: 'DELETE' })
    invalidateFetchCache('student-documents')
    notifyLiveChange(['documents'])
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
  notifyLiveChange(['documents'])
  void refresh()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">
          Documents
        </h1>
        <p class="text-sm text-muted-foreground">
          Organize study materials by category in private storage (max 20 MB).
        </p>
      </div>
      <Button class="pressable" @click="showUpload = true">
        <Icon name="i-lucide-upload" class="mr-2 size-4" />
        Upload File
      </Button>
    </div>

    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Input
        v-model="search"
        placeholder="Search documents by title or description..."
        class="sm:max-w-sm"
      />
      <div class="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          class="pressable"
          :variant="selectedCategory === 'all' ? 'default' : 'outline'"
          @click="selectedCategory = 'all'"
        >
          All
        </Button>
        <Button
          v-for="cat in DOCUMENT_CATEGORIES"
          :key="cat.value"
          size="sm"
          class="pressable"
          :variant="selectedCategory === cat.value ? 'default' : 'outline'"
          @click="selectedCategory = cat.value"
        >
          {{ cat.label }}
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load documents</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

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
      <Card v-for="doc in filteredDocuments" :key="doc.id">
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
            <Badge variant="secondary" class="shrink-0">
              {{ documentCategoryLabel(doc.category) }}
            </Badge>
          </div>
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

      <Card v-if="filteredDocuments.length === 0" key="empty-docs-mobile">
        <CardContent class="flex flex-col items-center gap-3 py-10 text-center">
          <MotionStateIllustration name="empty-docs" size="lg" />
          <p class="text-sm text-muted-foreground">
            {{ search || selectedCategory !== 'all' ? 'No documents match your filter.' : 'No documents uploaded yet.' }}
          </p>
        </CardContent>
      </Card>
    </TransitionGroup>

    <!-- Desktop table -->
    <Card class="hidden overflow-hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Document</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Size</TableHead>
            <TableHead>Uploaded</TableHead>
            <TableHead class="text-right">
              Actions
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody v-if="pending && !documents">
          <TableRow>
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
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
            <TableCell colspan="5" class="py-10 text-center">
              <div class="flex flex-col items-center gap-3">
                <MotionStateIllustration name="empty-docs" size="lg" />
                <p class="text-sm text-muted-foreground">
                  {{ search || selectedCategory !== 'all' ? 'No documents match your filter.' : 'No documents uploaded yet.' }}
                </p>
              </div>
            </TableCell>
          </TableRow>
        </TransitionGroup>
      </Table>
    </Card>

    <ContentDocumentUploadDialog v-model:open="showUpload" @uploaded="handleDocumentsChanged()" />
    <ContentDocumentEditDialog :document="editingDoc" @close="editingDoc = null" @updated="handleDocumentsChanged()" />
  </div>
</template>
