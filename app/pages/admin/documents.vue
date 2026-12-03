<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

interface DocumentRow {
  id: string
  title: string
  description: string | null
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

const { data: documents, pending, error, refresh } = await useFetch<DocumentRow[]>('/api/documents')

const showUpload = ref(false)
const uploadTitle = ref('')
const uploadDescription = ref('')
const selectedFile = ref<File | null>(null)
const uploading = ref(false)

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] || null
  selectedFile.value = file
  if (file && !uploadTitle.value.trim()) {
    uploadTitle.value = file.name
  }
}

async function uploadDocument() {
  if (!selectedFile.value) {
    toast.error('Please choose a file first')
    return
  }
  if (selectedFile.value.size > 20 * 1024 * 1024) {
    toast.error('File exceeds the 20 MB limit')
    return
  }

  uploading.value = true
  try {
    const formData = new FormData()
    formData.append('file', selectedFile.value)
    if (uploadTitle.value.trim())
      formData.append('title', uploadTitle.value.trim())
    if (uploadDescription.value.trim())
      formData.append('description', uploadDescription.value.trim())

    await $fetch('/api/documents', {
      method: 'POST',
      body: formData,
    })

    uploadTitle.value = ''
    uploadDescription.value = ''
    selectedFile.value = null
    showUpload.value = false
    toast.success('Document uploaded')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Upload failed')
  }
  finally {
    uploading.value = false
  }
}

async function downloadDoc(doc: DocumentRow) {
  try {
    const res = await $fetch<{ url: string }>(`/api/documents/${doc.id}/download`)
    window.open(res.url, '_blank', 'noopener,noreferrer')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to generate download link')
  }
}

async function removeDoc(doc: DocumentRow) {
  try {
    await $fetch(`/api/documents/${doc.id}`, { method: 'DELETE' })
    toast.success('Document deleted')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete document')
  }
}

function formatBytes(bytes: number | null) {
  if (!bytes)
    return '—'
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString()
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
          Upload study materials to private storage (max 20 MB: PDF, images, Office, TXT/CSV).
        </p>
      </div>
      <Button @click="showUpload = true">
        <Icon name="i-lucide-upload" class="mr-2 size-4" />
        Upload File
      </Button>
    </div>

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead>Description</TableHead>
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
          <TableRow v-for="doc in (documents ?? [])" v-else :key="doc.id">
            <TableCell class="font-medium">
              {{ doc.title }}
            </TableCell>
            <TableCell class="text-muted-foreground">
              {{ doc.description || '—' }}
            </TableCell>
            <TableCell>{{ formatBytes(doc.size_bytes) }}</TableCell>
            <TableCell>{{ formatDate(doc.created_at) }}</TableCell>
            <TableCell class="text-right">
              <div class="flex justify-end gap-2">
                <Button variant="outline" size="sm" @click="downloadDoc(doc)">
                  Download
                </Button>
                <Button variant="ghost" size="sm" class="text-destructive" @click="removeDoc(doc)">
                  Delete
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="!pending && (documents?.length ?? 0) === 0">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              No documents uploaded yet.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>

    <Dialog v-model:open="showUpload">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload Document</DialogTitle>
          <DialogDescription>
            Files are stored privately and shared via 60-second signed links.
          </DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="uploadDocument">
          <div class="space-y-2">
            <Label for="doc-file">File (max 20 MB)</Label>
            <Input
              id="doc-file"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
              required
              @change="onFileChange"
            />
          </div>
          <div class="space-y-2">
            <Label for="doc-title">Title</Label>
            <Input id="doc-title" v-model="uploadTitle" placeholder="e.g. Week 6 Worksheet" />
          </div>
          <div class="space-y-2">
            <Label for="doc-desc">Description (optional)</Label>
            <Textarea id="doc-desc" v-model="uploadDescription" placeholder="Short summary for students..." rows="2" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="showUpload = false">
              Cancel
            </Button>
            <Button type="submit" :disabled="uploading || !selectedFile">
              {{ uploading ? 'Uploading...' : 'Upload' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
