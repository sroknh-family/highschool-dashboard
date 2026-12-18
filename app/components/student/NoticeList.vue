<script setup lang="ts">
import type { AnnouncementDTO } from '#shared/types/domain'

defineProps<{ notices: AnnouncementDTO[], read: string[] }>()
defineEmits<{ open: [notice: AnnouncementDTO] }>()
const { s } = useStudentCopy()
const { formatDate, formatClassLabel, announcementCategoryLabel } = useFormatters()

function noticeAudienceLabel(notice: AnnouncementDTO) {
  if (notice.targetClasses?.length)
    return notice.targetClasses.map(c => formatClassLabel(c)).join(', ')
  if (notice.classInfo)
    return formatClassLabel(notice.classInfo)
  return announcementCategoryLabel(notice.category)
}
</script>

<template>
  <div class="student-surface p-4">
    <ul v-if="notices.length" class="divide-y">
      <li v-for="notice in notices" :key="notice.id">
        <button class="flex w-full min-w-0 items-center gap-3 rounded-lg px-1 py-3 text-start hover:bg-muted" type="button" @click="$emit('open', notice)">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
            <Icon :name="notice.pinned ? 'i-lucide-pin' : 'i-lucide-bell'" class="size-4" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block break-words text-sm font-semibold">{{ notice.title }}</span>
            <span class="block text-xs text-muted-foreground">{{ [noticeAudienceLabel(notice), formatDate(notice.created_at)].join(' · ') }}</span>
          </span>
          <span v-if="!read.includes(notice.id)" class="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">{{ s('unread') }}</span>
          <Icon name="i-lucide-chevron-right" class="size-4 shrink-0 text-muted-foreground" />
        </button>
      </li>
    </ul>
    <p v-else class="text-sm text-muted-foreground">
      {{ s('noNotices') }}
    </p>
  </div>
</template>
