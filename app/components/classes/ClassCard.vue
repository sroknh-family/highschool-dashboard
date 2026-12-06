<script setup lang="ts">
import type { ClassDTO } from '#shared/types/domain'

withDefaults(defineProps<{
  item: ClassDTO
  busy?: boolean
}>(), {
  busy: false,
})

defineEmits<{
  edit: [item: ClassDTO]
  toggleActive: [item: ClassDTO]
  delete: [item: ClassDTO]
}>()

const { formatPrice } = useFormatters()
</script>

<template>
  <Card class="motion-card flex h-full flex-col">
    <CardHeader class="space-y-2 pb-3">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1">
          <CardTitle class="truncate text-lg leading-snug">
            {{ item.subject }}
          </CardTitle>
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge v-if="item.grade" variant="outline">
              {{ item.grade }}
            </Badge>
            <Badge :variant="item.active ? 'default' : 'secondary'">
              {{ item.active ? 'Active' : 'Archived' }}
            </Badge>
          </div>
        </div>
        <span class="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-sm font-bold text-primary tabular-nums">
          {{ formatPrice(item.price, item.currency) }}
        </span>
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
      <div class="flex items-center gap-2 text-muted-foreground">
        <Icon name="i-lucide-file-text" class="size-4 shrink-0 text-primary/80" />
        <span class="tabular-nums">{{ item.documentCount }} document(s)</span>
      </div>
      <p v-if="item.description" class="pt-1 text-xs text-muted-foreground line-clamp-2">
        {{ item.description }}
      </p>
    </CardContent>

    <CardFooter class="flex flex-wrap gap-1.5 pt-2">
      <Button variant="outline" size="sm" class="pressable flex-1" as-child>
        <NuxtLink :to="`/admin/documents?classId=${item.id}`">
          <Icon name="i-lucide-folder-open" class="mr-1.5 size-3.5" />
          Docs
        </NuxtLink>
      </Button>
      <Button variant="outline" size="sm" class="pressable" :disabled="busy" @click="$emit('edit', item)">
        Edit
      </Button>
      <Button variant="ghost" size="sm" class="pressable" :disabled="busy" @click="$emit('toggleActive', item)">
        {{ item.active ? 'Archive' : 'Activate' }}
      </Button>
      <Button variant="ghost" size="sm" class="pressable text-destructive" :disabled="busy" @click="$emit('delete', item)">
        Delete
      </Button>
    </CardFooter>
  </Card>
</template>
