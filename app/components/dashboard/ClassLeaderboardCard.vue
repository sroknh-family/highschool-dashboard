<script setup lang="ts">
import type { ClassPerformanceDTO } from '#shared/types/domain'

defineProps<{
  items: ClassPerformanceDTO[]
}>()

const { t } = useLocale()
const { formatMoney } = useFormatters()
</script>

<template>
  <Card class="motion-card flex h-full flex-col">
    <CardHeader class="flex flex-row items-center justify-between gap-2 pb-3">
      <div>
        <CardTitle class="text-base">
          {{ t('dashboard.classLeaderboard') }}
        </CardTitle>
        <CardDescription>
          {{ t('dashboard.classLeaderboardDesc') }}
        </CardDescription>
      </div>
      <Button variant="ghost" size="sm" as-child>
        <NuxtLink to="/admin/classes">
          {{ t('nav.classes') }}
          <Icon name="i-lucide-arrow-right" class="ml-1 size-3.5" />
        </NuxtLink>
      </Button>
    </CardHeader>

    <CardContent class="flex-1">
      <div v-if="items.length === 0" class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-8 text-center">
        <Icon name="i-lucide-book-open" class="size-6 text-muted-foreground" />
        <p class="text-sm text-muted-foreground">
          No classes created yet.
        </p>
        <Button size="sm" variant="outline" as-child>
          <NuxtLink to="/admin/classes">
            {{ t('classes.create') }}
          </NuxtLink>
        </Button>
      </div>

      <div v-else class="divide-y">
        <NuxtLink
          v-for="cls in items.slice(0, 6)"
          :key="cls.classId"
          :to="`/admin/payments?classId=${cls.classId}`"
          class="group block space-y-2 py-3 first:pt-0 last:pb-0"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-1.5">
              <span class="truncate text-sm font-medium group-hover:text-primary group-hover:underline">
                {{ cls.subject }}
              </span>
              <Badge v-if="cls.grade" variant="outline" class="text-[10px] font-normal">
                {{ cls.grade }}
              </Badge>
              <Badge v-if="cls.groupName" variant="secondary" class="text-[10px] font-normal">
                {{ cls.groupName }}
              </Badge>
            </div>
            <div class="flex shrink-0 items-center gap-2 text-xs tabular-nums">
              <span class="text-muted-foreground">
                {{ cls.paidCount }}/{{ cls.studentCount }} {{ t('status.paid').toLowerCase() }}
              </span>
              <Badge
                :variant="cls.collectionRate >= 80 ? 'default' : cls.collectionRate >= 40 ? 'secondary' : 'outline'"
                class="text-[11px]"
              >
                {{ cls.collectionRate }}%
              </Badge>
            </div>
          </div>

          <MotionProgressBar
            :value="cls.collected"
            :max="Math.max(cls.expected, 1)"
            :tone="cls.collectionRate >= 80 ? 'emerald' : cls.collectionRate >= 40 ? 'amber' : 'primary'"
          />

          <div class="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>{{ cls.studentCount }} student(s)</span>
            <span>
              <strong class="text-foreground">{{ formatMoney(cls.collected, cls.currency) }}</strong>
              / {{ formatMoney(cls.expected, cls.currency) }}
            </span>
          </div>
        </NuxtLink>
      </div>
    </CardContent>
  </Card>
</template>
