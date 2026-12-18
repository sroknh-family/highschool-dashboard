<script setup lang="ts">
import type { ClassSummaryDTO } from '#shared/types/domain'
import { studentSubjectTone } from '~/utils/studentSchedule'

defineProps<{ classroom: ClassSummaryDTO, enrolled?: boolean }>()
const { s } = useStudentCopy()
const { formatMoney } = useFormatters()
</script>

<template>
  <article class="student-surface motion-card flex min-w-0 flex-col gap-3 p-4">
    <div class="flex min-w-0 items-start gap-3">
      <span :data-tone="studentSubjectTone(classroom.subject)" class="student-tone grid size-10 shrink-0 place-items-center rounded-xl">
        <Icon name="i-lucide-book-open" class="size-[18px]" />
      </span>
      <div class="min-w-0 flex-1">
        <h3 class="break-words font-semibold">
          {{ classroom.subject }}
        </h3>
        <p v-if="classroom.grade || classroom.group_name" class="break-words text-xs text-muted-foreground">
          {{ [classroom.grade, classroom.group_name].filter(Boolean).join(' · ') }}
        </p>
      </div>
      <span v-if="enrolled" class="rounded-lg bg-accent px-2 py-1 text-xs font-medium text-accent-foreground">{{ s('enrolled') }}</span>
      <span v-else class="shrink-0 text-xs font-semibold tabular-nums">{{ s('fee', { amount: formatMoney(classroom.price, classroom.currency) }) }}</span>
    </div>
    <div class="grid gap-1.5 text-sm text-muted-foreground">
      <p class="flex items-start gap-2 break-words">
        <Icon name="i-lucide-user-round" class="mt-0.5 size-4 shrink-0" />{{ classroom.teacher_name }}
      </p>
      <p v-if="classroom.schedule_time" class="flex items-start gap-2 break-words">
        <Icon name="i-lucide-clock" class="mt-0.5 size-4 shrink-0" />{{ classroom.schedule_time }}
      </p>
    </div>
    <div v-if="$slots.default" class="mt-auto border-t pt-3">
      <slot />
    </div>
  </article>
</template>
