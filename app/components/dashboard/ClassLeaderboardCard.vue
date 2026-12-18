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
      <CardTitle class="text-base font-semibold">
        {{ t('dashboard.classLeaderboard') }}
      </CardTitle>
      <Button variant="ghost" size="sm" class="motion-pill pressable group h-8 text-xs text-muted-foreground" as-child>
        <NuxtLink to="/admin/classes">
          {{ t('nav.classes') }}
          <Icon name="i-lucide-arrow-right" class="motion-icon-nudge ml-1 size-3.5" />
        </NuxtLink>
      </Button>
    </CardHeader>

    <CardContent class="flex-1">
      <Transition name="fade-swap" mode="out-in">
        <div v-if="items.length === 0" key="empty" class="py-10 text-center text-sm text-muted-foreground">
          No classes created yet.
          <NuxtLink to="/admin/classes" class="motion-pill pressable ml-1 inline-block text-primary underline">
            {{ t('classes.create') }}
          </NuxtLink>
        </div>

        <div v-else key="list">
          <TransitionGroup name="list" tag="div" class="divide-y">
            <NuxtLink
              v-for="cls in items.slice(0, 6)"
              :key="cls.classId"
              :to="`/admin/payments?classId=${cls.classId}`"
              class="motion-row pressable group -mx-1.5 block space-y-1.5 rounded-md px-1.5 py-2.5 first:pt-1 last:pb-1"
            >
              <div class="flex items-center justify-between gap-3">
                <div class="flex min-w-0 items-center gap-2">
                  <span class="truncate text-sm font-medium transition-colors group-hover:text-primary">
                    {{ cls.subject }}
                  </span>
                  <span v-if="cls.grade || cls.groupName" class="truncate text-xs text-muted-foreground">
                    {{ [cls.grade, cls.groupName].filter(Boolean).join(' · ') }}
                  </span>
                </div>
                <div class="shrink-0 text-xs tabular-nums">
                  <span class="font-medium text-foreground">{{ formatMoney(cls.collected, cls.currency) }}</span>
                  <span class="text-muted-foreground"> / {{ formatMoney(cls.expected, cls.currency) }}</span>
                </div>
              </div>

              <div class="flex items-center gap-3">
                <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    class="h-full w-full origin-left rounded-full transition-transform duration-500 ease-[var(--ease-smooth)]"
                    :class="cls.collectionRate >= 80 ? 'bg-emerald-500' : cls.collectionRate >= 40 ? 'bg-amber-500' : 'bg-primary'"
                    :style="{ transform: `scaleX(${Math.min(1, Math.max(0, cls.collectionRate / 100))})` }"
                  />
                </div>
                <span class="w-16 text-right text-[11px] text-muted-foreground tabular-nums">
                  {{ cls.studentCount }} stu · {{ cls.collectionRate }}%
                </span>
              </div>
            </NuxtLink>
          </TransitionGroup>
        </div>
      </Transition>
    </CardContent>
  </Card>
</template>
