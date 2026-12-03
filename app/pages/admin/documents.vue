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

const { data: documents, pending, error, refresh } = await useFetch<DocumentDTO[]>('/api/documents')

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

async function downloadDoc(doc: DocumentDTO) {
  try {
    const res = await $fetch<{ url: string }>(`/api/documents/${doc.id}/download`)
    window.open(res.url, '_blank', 'noopener,noreferrer')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to generate download link')
  }
}

async function removeDoc(doc: DocumentDTO) {
  try {
    await $fetch(`/api/documents/${doc.id}`, { method: 'DELETE' })
    toast.success(`Deleted "${doc.title}"`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete document')
  }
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
      <Button @click="showUpload = true">
        <Icon name="i-lucide-upload" class="mr-2 size-4" />
        Upload File
      </Button>
    </div>

    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Input
        v-model="search"
        placeholder="Search documents by title or description..."
        class="max-w-sm"
      />
      <div class="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          :variant="selectedCategory === 'all' ? 'default' : 'outline'"
          @click="selectedCategory = 'all'"
        >
          All
        </Button>
        <Button
          v-for="cat in DOCUMENT_CATEGORIES"
          :key="cat.value"
          size="sm"
          :variant="selectedCategory === cat.value ? 'default' : 'outline'"
          @click="selectedCategory = cat.value"
        >
          {{ cat.label }}
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card>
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
        <TableBody>
          <TableRow v-if="pending">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              Loading documents...
            </TableCell>
          </TableRow>
          <TableRow v-for="doc in filteredDocuments" v-else :key="doc.id">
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
                <Button variant="outline" size="sm" @click="downloadDoc(doc)">
                  Download
                </Button>
                <Button variant="ghost" size="sm" @click="editingDoc = doc">
                  Edit
                </Button>
                <Button variant="ghost" size="sm" class="text-destructive" @click="removeDoc(doc)">
                  Delete
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="!pending && filteredDocuments.length === 0">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              {{ search || selectedCategory !== 'all' ? 'No documents match your filter.' : 'No documents uploaded yet.' }}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>

    <ContentDocumentUploadDialog v-model:open="showUpload" @uploaded="refresh()" />
    <ContentDocumentEditDialog :document="editingDoc" @close="editingDoc = null" @updated="refresh()" />
  </div>
</template>
