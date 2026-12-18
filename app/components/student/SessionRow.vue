<script setup lang="ts">
import type { StudentSession } from '~/utils/studentSchedule'
import { formatClassDisplayName } from '#shared/constants/content'
import { studentSubjectTone } from '~/utils/studentSchedule'

const props = defineProps<{ session: StudentSession, next?: boolean }>()
const { s } = useStudentCopy()
const { formatTime } = useFormatters()

const duration = computed(() => {
  const toMinutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
  return toMinutes(props.session.endTime) - toMinutes(props.session.startTime)
})
</script>

<template>
  <div class="motion-row flex min-w-0 items-center gap-3 rounded-lg px-1.5 py-2.5">
    <span :data-tone="studentSubjectTone(session.classroom?.subject || '')" class="student-tone grid size-10 shrink-0 place-items-center rounded-xl">
      <Icon name="i-lucide-clock-3" class="size-[18px]" />
    </span>
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-x-2">
        <p class="break-words text-sm font-semibold">
          {{ session.classroom ? formatClassDisplayName(session.classroom) : (session.room || s('schoolSchedule')) }}
        </p>
        <span v-if="session.kind === 'makeup'" class="rounded bg-amber-500/15 px-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">Make-up</span>
        <span v-if="next" class="rounded bg-accent px-1.5 text-xs font-medium text-accent-foreground">{{ s('next') }}</span>
      </div>
      <p class="text-xs text-muted-foreground">
        {{ formatTime(session.startTime) }}–{{ formatTime(session.endTime) }}
        <template v-if="duration > 0">
          · {{ s('minutes', { count: duration }) }}
        </template>
      </p>
    </div>
    <slot />
  </div>
</template>
