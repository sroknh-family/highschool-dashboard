<script setup lang="ts">
import type { ClassDTO, ClassPerformanceDTO } from '#shared/types/domain'
import { getSubjectDotClass } from '#shared/utils/classUtils'

const props = withDefaults(defineProps<{
  item: ClassDTO
  busy?: boolean
  pendingRequestCount?: number
  performance?: ClassPerformanceDTO | null
}>(), {
  busy: false,
  pendingRequestCount: 0,
  performance: null,
})

defineEmits<{
  edit: [item: ClassDTO]
  duplicate: [item: ClassDTO]
  manageStudents: [item: ClassDTO]
  toggleActive: [item: ClassDTO]
  delete: [item: ClassDTO]
}>()

const { t } = useLocale()
const { formatMoney } = useFormatters()

const documentsLink = computed(() =>
  props.item.grade
    ? `/admin/documents?grade=${encodeURIComponent(props.item.grade)}`
    : `/admin/documents?classId=${props.item.id}`,
)

const subjectDotClass = computed(() => getSubjectDotClass(props.item.subject))
</script>

<template>
  <Card class="motion-card flex h-full flex-col" :class="!item.active ? 'opacity-75' : ''">
    <CardHeader class="space-y-2 pb-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-1.5">
          <span class="inline-flex items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
            <span class="size-1.5 shrink-0 rounded-full" :class="subjectDotClass" aria-hidden="true" />
            {{ item.grade || 'No Grade' }}
          </span>
          <Badge v-if="!item.active" variant="secondary" class="shrink-0 text-[10px]">
            {{ t('common.archived') }}
          </Badge>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              class="pressable size-7 shrink-0 text-muted-foreground"
              :disabled="busy"
              aria-label="Class actions"
            >
              <Icon name="i-lucide-more-horizontal" class="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem @click="$emit('duplicate', item)">
              <Icon name="i-lucide-copy" class="mr-2 size-4" />
              Duplicate Class
            </DropdownMenuItem>
            <DropdownMenuItem as-child>
              <NuxtLink :to="documentsLink">
                <Icon name="i-lucide-folder-open" class="mr-2 size-4" />
                View Documents
              </NuxtLink>
            </DropdownMenuItem>
            <DropdownMenuItem @click="$emit('toggleActive', item)">
              <Icon :name="item.active ? 'i-lucide-archive' : 'i-lucide-check-circle-2'" class="mr-2 size-4" />
              {{ item.active ? 'Archive' : 'Activate' }}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem class="text-destructive focus:text-destructive" @click="$emit('delete', item)">
              <Icon name="i-lucide-trash-2" class="mr-2 size-4" />
              {{ t('common.delete') }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div class="flex items-baseline justify-between gap-3">
        <div class="min-w-0 space-y-0.5">
          <CardTitle class="truncate text-base font-semibold tracking-tight">
            {{ item.subject }}
          </CardTitle>
          <p v-if="item.group_name" class="truncate text-xs font-medium text-muted-foreground">
            {{ item.group_name }}
          </p>
        </div>

        <span class="shrink-0 text-right text-sm font-semibold text-foreground tabular-nums">
          {{ formatMoney(item.price, item.currency) }}<span class="text-[11px] font-normal text-muted-foreground">/mo</span>
        </span>
      </div>
    </CardHeader>

    <CardContent class="flex-1 space-y-3 text-sm">
      <div class="space-y-1.5 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
        <div class="flex items-center gap-2 font-medium text-foreground">
          <Icon name="i-lucide-clock" class="size-3.5 shrink-0 text-primary/80" />
          <span class="truncate">{{ item.schedule_time }}</span>
        </div>
        <div class="flex items-center gap-2 text-muted-foreground">
          <Icon name="i-lucide-user" class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="truncate">{{ item.teacher_name }}</span>
        </div>
      </div>

      <p v-if="item.description" class="text-xs text-muted-foreground line-clamp-2">
        {{ item.description }}
      </p>

      <div v-if="item.active && performance && performance.studentCount > 0" class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 text-xs tabular-nums">
          <span class="text-muted-foreground">
            This month: {{ performance.paidCount }}/{{ performance.studentCount }} paid
          </span>
          <NuxtLink
            v-if="performance.unpaidCount > 0"
            :to="`/admin/payments?classId=${item.id}&status=outstanding`"
            class="font-medium text-amber-600 hover:underline dark:text-amber-400"
          >
            {{ performance.unpaidCount }} unpaid
          </NuxtLink>
          <span v-else class="font-medium text-emerald-600 dark:text-emerald-400">
            All paid
          </span>
        </div>
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            class="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
            :style="{ width: `${Math.min(100, Math.max(0, performance.collectionRate))}%` }"
          />
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
        <span>{{ item.studentCount }} {{ item.studentCount === 1 ? 'student' : 'students' }}</span>
        <NuxtLink
          :to="documentsLink"
          class="inline-flex items-center gap-1 transition-colors hover:text-foreground hover:underline"
        >
          <Icon name="i-lucide-file-text" class="size-3.5 shrink-0" />
          {{ item.documentCount }} doc(s)
        </NuxtLink>
        <button
          v-if="pendingRequestCount > 0"
          type="button"
          class="motion-pill pressable inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 transition-colors hover:bg-amber-500/20 dark:text-amber-400"
          :disabled="busy"
          @click="$emit('manageStudents', item)"
        >
          {{ pendingRequestCount }} pending
        </button>
      </div>
    </CardContent>

    <CardFooter class="flex items-center gap-1.5 border-t pt-3">
      <Button
        variant="outline"
        size="sm"
        class="pressable flex-1 justify-center"
        :disabled="busy"
        @click="$emit('manageStudents', item)"
      >
        <Icon name="i-lucide-users" class="mr-1.5 size-3.5" />
        <span>{{ t('classes.manageStudents') }}</span>
        <span
          v-if="pendingRequestCount > 0"
          class="ml-1.5 size-1.5 rounded-full bg-amber-500"
          aria-hidden="true"
        />
      </Button>
      <Button variant="outline" size="sm" class="pressable shrink-0" as-child>
        <NuxtLink :to="`/admin/payments?classId=${item.id}`">
          <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
          {{ t('classes.payments') }}
        </NuxtLink>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        class="pressable size-8 shrink-0 text-muted-foreground hover:text-foreground"
        :disabled="busy"
        title="Edit class"
        aria-label="Edit class"
        @click="$emit('edit', item)"
      >
        <Icon name="i-lucide-pencil" class="size-3.5" />
      </Button>
    </CardFooter>
  </Card>
</template>
