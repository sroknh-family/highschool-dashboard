<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'

withDefaults(defineProps<{
  item: ClassDTO
  busy?: boolean
  pendingRequestCount?: number
}>(), {
  busy: false,
  pendingRequestCount: 0,
})

defineEmits<{
  edit: [item: ClassDTO]
  manageStudents: [item: ClassDTO]
  toggleActive: [item: ClassDTO]
  delete: [item: ClassDTO]
}>()

const { t } = useLocale()
const { formatMoney } = useFormatters()
</script>

<template>
  <Card class="motion-card flex h-full flex-col">
    <CardHeader class="space-y-2 pb-3">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1">
          <CardTitle class="truncate text-lg leading-snug">
            {{ item.subject }}
          </CardTitle>
          <p v-if="item.group_name" class="truncate text-xs font-medium text-primary">
            {{ item.group_name }}
          </p>
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge v-if="item.grade" variant="outline">
              {{ item.grade }}
            </Badge>
            <Badge :variant="item.active ? 'default' : 'secondary'">
              {{ item.active ? t('common.active') : t('common.archived') }}
            </Badge>
            <NuxtLink v-if="pendingRequestCount > 0" to="/admin/approvals#class-requests">
              <Badge variant="outline" class="border-amber-500/50 text-amber-600 hover:bg-amber-500/10">
                {{ pendingRequestCount }} pending
              </Badge>
            </NuxtLink>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <span class="rounded-full bg-primary/10 px-3 py-1 text-sm font-bold text-primary tabular-nums">
            {{ formatMoney(item.price, item.currency) }}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8 text-muted-foreground"
                :disabled="busy"
                aria-label="Class actions"
              >
                <Icon name="i-lucide-more-horizontal" class="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem @click="$emit('edit', item)">
                <Icon name="i-lucide-pencil" class="mr-2 size-4" />
                {{ t('common.edit') }}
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

    <CardContent class="flex-1 space-y-2 text-sm">
      <div class="flex items-center gap-2 text-muted-foreground">
        <Icon name="i-lucide-user" class="size-4 shrink-0 text-primary/80" />
        <span class="truncate text-foreground">{{ item.teacher_name }}</span>
      </div>
      <div class="flex items-center gap-2 text-muted-foreground">
        <Icon name="i-lucide-clock" class="size-4 shrink-0 text-primary/80" />
        <span class="truncate">{{ item.schedule_time }}</span>
      </div>
      <div class="flex items-center gap-4 text-muted-foreground">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 tabular-nums transition-colors hover:text-foreground"
          @click="$emit('manageStudents', item)"
        >
          <Icon name="i-lucide-users" class="size-4 shrink-0 text-primary/80" />
          {{ t('classes.enrolledCount', { count: item.studentCount }) }}
        </button>
        <NuxtLink
          :to="item.grade ? `/admin/documents?grade=${encodeURIComponent(item.grade)}` : `/admin/documents?classId=${item.id}`"
          class="inline-flex items-center gap-1.5 tabular-nums transition-colors hover:text-foreground"
        >
          <Icon name="i-lucide-file-text" class="size-4 shrink-0 text-primary/80" />
          {{ item.documentCount }} doc(s)
        </NuxtLink>
      </div>
      <p v-if="item.description" class="pt-1 text-xs text-muted-foreground line-clamp-2">
        {{ item.description }}
      </p>
    </CardContent>

    <CardFooter class="flex flex-wrap gap-2 pt-2">
      <Button variant="outline" size="sm" class="pressable flex-1" :disabled="busy" @click="$emit('manageStudents', item)">
        <Icon name="i-lucide-users" class="mr-1.5 size-3.5" />
        {{ t('classes.manageStudents') }}
      </Button>
      <Button variant="outline" size="sm" class="pressable" as-child>
        <NuxtLink :to="`/admin/payments?classId=${item.id}`">
          <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
          {{ t('classes.payments') }}
        </NuxtLink>
      </Button>
      <Button variant="outline" size="sm" class="pressable" as-child>
        <NuxtLink :to="item.grade ? `/admin/documents?grade=${encodeURIComponent(item.grade)}` : `/admin/documents?classId=${item.id}`">
          <Icon name="i-lucide-folder-open" class="mr-1.5 size-3.5" />
          Docs
        </NuxtLink>
      </Button>
    </CardFooter>
  </Card>
</template>
