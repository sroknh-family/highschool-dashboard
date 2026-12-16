<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'

const props = withDefaults(defineProps<{
  item: ClassDTO
  busy?: boolean
  pendingRequestCount?: number
}>(), {
  busy: false,
  pendingRequestCount: 0,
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
</script>

<template>
  <Card class="motion-card flex h-full flex-col" :class="!item.active ? 'opacity-75' : ''">
    <CardHeader class="space-y-1 pb-3">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-0.5">
          <div class="flex items-center gap-2">
            <CardTitle class="truncate text-base font-semibold tracking-tight">
              {{ item.subject }}
            </CardTitle>
            <Badge v-if="!item.active" variant="secondary" class="shrink-0 text-[10px]">
              {{ t('common.archived') }}
            </Badge>
          </div>
          <p class="truncate text-xs text-muted-foreground">
            {{ [item.grade, item.group_name].filter(Boolean).join(' · ') || 'No grade set' }}
          </p>
        </div>

        <div class="flex shrink-0 items-center gap-1">
          <span class="text-sm font-semibold text-foreground tabular-nums">
            {{ formatMoney(item.price, item.currency) }}<span class="text-[11px] font-normal text-muted-foreground">/mo</span>
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-7 text-muted-foreground"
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
      </div>
    </CardHeader>

    <CardContent class="flex-1 space-y-1.5 text-sm">
      <div class="flex items-center gap-2 text-muted-foreground">
        <Icon name="i-lucide-user" class="size-4 shrink-0 text-primary/80" />
        <span class="truncate text-foreground">{{ item.teacher_name }}</span>
      </div>
      <div class="flex items-center gap-2 text-muted-foreground">
        <Icon name="i-lucide-clock" class="size-4 shrink-0 text-primary/80" />
        <span class="truncate">{{ item.schedule_time }}</span>
      </div>
      <p v-if="item.description" class="pt-0.5 text-xs text-muted-foreground line-clamp-2">
        {{ item.description }}
      </p>

      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs text-muted-foreground tabular-nums">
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
          class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 transition-colors hover:bg-amber-500/20 dark:text-amber-400"
          :disabled="busy"
          @click="$emit('manageStudents', item)"
        >
          {{ pendingRequestCount }} pending
        </button>
      </div>
    </CardContent>

    <CardFooter class="flex items-center gap-2 border-t pt-3">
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
      <Button variant="outline" size="sm" class="pressable" as-child>
        <NuxtLink :to="`/admin/payments?classId=${item.id}`">
          <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
          {{ t('classes.payments') }}
        </NuxtLink>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="pressable px-2.5"
        :disabled="busy"
        aria-label="Edit class"
        @click="$emit('edit', item)"
      >
        <Icon name="i-lucide-pencil" class="mr-1 size-3.5" />
        {{ t('common.edit') }}
      </Button>
    </CardFooter>
  </Card>
</template>
