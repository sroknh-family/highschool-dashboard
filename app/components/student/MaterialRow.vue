<script setup lang="ts">
import type { DocumentDTO } from '#shared/types/domain'

const props = defineProps<{ document: DocumentDTO, saved?: boolean, folder?: string }>()
defineEmits<{ preview: [], save: [] }>()
const { t } = useLocale()
const { s } = useStudentCopy()
const { formatDate, formatBytes, documentFileIcon, documentCategoryLabel } = useFormatters()
const pdf = computed(() => props.document.mime_type === 'application/pdf' || /\.pdf$/i.test(props.document.title))
const downloadUrl = computed(() => `/api/documents/${props.document.id}/download?redirect=1`)
</script>

<template>
  <article class="motion-row flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-1.5 py-3 first:pt-2 last:pb-2">
    <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
      <Icon :name="documentFileIcon(document.mime_type, document.title)" class="size-5" />
    </span>
    <div class="min-w-0 flex-1 basis-40">
      <p class="break-words text-sm font-semibold">
        {{ document.title }}
      </p>
      <p class="break-words text-xs text-muted-foreground">
        {{ [document.classInfo?.subject, document.grade, documentCategoryLabel(document.category), formatDate(document.created_at), document.size_bytes ? formatBytes(document.size_bytes) : null].filter(Boolean).join(' · ') }}
      </p>
      <p v-if="document.description || folder" class="mt-1 break-words text-xs text-muted-foreground">
        {{ document.description || folder }}
      </p>
    </div>
    <div class="ml-auto flex shrink-0 items-center gap-0.5">
      <Button v-if="pdf" variant="ghost" class="pressable size-11 p-0" type="button" :aria-label="s('printPreview')" :title="s('printPreview')" @click="$emit('preview')">
        <Icon name="i-lucide-eye" class="size-4" />
      </Button>
      <Button v-else variant="ghost" class="pressable size-11 p-0" as-child>
        <a :href="`${downloadUrl}&inline=1`" :title="s('openFile')" :aria-label="s('openFile')" target="_blank" rel="noopener noreferrer">
          <Icon name="i-lucide-external-link" class="size-4" />
        </a>
      </Button>
      <Button variant="ghost" class="pressable size-11 p-0" as-child>
        <a :href="downloadUrl" :title="t('common.download')" :aria-label="t('common.download')">
          <Icon name="i-lucide-download" class="size-4" />
        </a>
      </Button>
      <Button variant="ghost" class="pressable size-11 p-0" type="button" :aria-pressed="saved" :aria-label="saved ? s('unbookmark') : s('bookmark')" :title="saved ? s('unbookmark') : s('bookmark')" @click="$emit('save')">
        <Icon name="i-lucide-bookmark" class="size-4 transition-transform duration-150" :class="{ 'fill-current text-primary scale-110': saved }" />
      </Button>
    </div>
  </article>
</template>
