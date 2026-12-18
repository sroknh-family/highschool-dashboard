<script setup lang="ts">
import type { ClassDTO, ClassPerformanceDTO } from '#shared/types/domain'
import { getSubjectDotClass } from '#shared/utils/classUtils'

withDefaults(defineProps<{
  items: ClassDTO[]
  busyId?: string | null
  pendingCountByClassId: Map<string, number>
  performanceByClassId: Map<string, ClassPerformanceDTO>
}>(), {
  busyId: null,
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

function documentsLinkFor(item: ClassDTO): string {
  return item.grade
    ? `/admin/documents?grade=${encodeURIComponent(item.grade)}`
    : `/admin/documents?classId=${item.id}`
}
</script>

<template>
  <div class="overflow-x-auto rounded-lg border bg-card">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Class</TableHead>
          <TableHead>Schedule &amp; Teacher</TableHead>
          <TableHead>Students</TableHead>
          <TableHead>Monthly Tuition</TableHead>
          <TableHead class="text-right">
            {{ t('common.actions') }}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TransitionGroup
        tag="tbody"
        name="list"
        data-slot="table-body"
        class="[&_tr:last-child]:border-0"
      >
        <TableRow
          v-for="item in items"
          :key="item.id"
          class="motion-row"
          :class="!item.active ? 'opacity-70' : ''"
        >
          <TableCell class="min-w-44">
            <div class="flex items-center gap-2">
              <span class="size-2 shrink-0 rounded-full" :class="getSubjectDotClass(item.subject)" aria-hidden="true" />
              <span class="font-medium text-foreground">{{ item.subject }}</span>
              <Badge v-if="!item.active" variant="secondary" class="text-[10px]">
                {{ t('common.archived') }}
              </Badge>
            </div>
            <p class="mt-0.5 pl-4 text-xs text-muted-foreground">
              {{ [item.grade, item.group_name].filter(Boolean).join(' · ') || 'No grade set' }}
            </p>
          </TableCell>

          <TableCell class="min-w-48">
            <p class="text-sm font-medium text-foreground">
              {{ item.schedule_time }}
            </p>
            <p class="text-xs text-muted-foreground">
              {{ item.teacher_name }}
            </p>
          </TableCell>

          <TableCell class="min-w-36 tabular-nums">
            <div class="flex flex-wrap items-center gap-1.5 text-sm">
              <span>{{ item.studentCount }}</span>
              <button
                v-if="(pendingCountByClassId.get(item.id) ?? 0) > 0"
                type="button"
                class="motion-pill pressable inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 transition-colors hover:bg-amber-500/20 dark:text-amber-400"
                :disabled="busyId === item.id"
                @click="$emit('manageStudents', item)"
              >
                {{ pendingCountByClassId.get(item.id) }} pending
              </button>
            </div>
            <NuxtLink
              :to="documentsLinkFor(item)"
              class="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              <Icon name="i-lucide-file-text" class="size-3" />
              {{ item.documentCount }} doc(s)
            </NuxtLink>
          </TableCell>

          <TableCell class="min-w-36 tabular-nums">
            <p class="text-sm font-semibold text-foreground">
              {{ formatMoney(item.price, item.currency) }}<span class="text-[11px] font-normal text-muted-foreground">/mo</span>
            </p>
            <template v-if="item.active && performanceByClassId.get(item.id) && performanceByClassId.get(item.id)!.studentCount > 0">
              <p class="text-xs text-muted-foreground">
                {{ performanceByClassId.get(item.id)!.paidCount }}/{{ performanceByClassId.get(item.id)!.studentCount }} paid
                <NuxtLink
                  v-if="performanceByClassId.get(item.id)!.unpaidCount > 0"
                  :to="`/admin/payments?classId=${item.id}&status=outstanding`"
                  class="ml-1 font-medium text-amber-600 hover:underline dark:text-amber-400"
                >
                  · {{ performanceByClassId.get(item.id)!.unpaidCount }} unpaid
                </NuxtLink>
              </p>
            </template>
          </TableCell>

          <TableCell class="text-right">
            <div class="inline-flex items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="sm"
                class="pressable h-8"
                :disabled="busyId === item.id"
                @click="$emit('manageStudents', item)"
              >
                <Icon name="i-lucide-users" class="mr-1.5 size-3.5" />
                {{ t('classes.manageStudents') }}
              </Button>
              <Button variant="outline" size="sm" class="pressable h-8" as-child>
                <NuxtLink :to="`/admin/payments?classId=${item.id}`">
                  <Icon name="i-lucide-credit-card" class="mr-1.5 size-3.5" />
                  {{ t('classes.payments') }}
                </NuxtLink>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                class="pressable size-8 text-muted-foreground hover:text-foreground"
                :disabled="busyId === item.id"
                title="Edit class"
                aria-label="Edit class"
                @click="$emit('edit', item)"
              >
                <Icon name="i-lucide-pencil" class="size-3.5" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger as-child>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    class="pressable size-8 text-muted-foreground"
                    :disabled="busyId === item.id"
                    aria-label="More class actions"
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
                    <NuxtLink :to="documentsLinkFor(item)">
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
          </TableCell>
        </TableRow>
      </TransitionGroup>
    </Table>
  </div>
</template>
