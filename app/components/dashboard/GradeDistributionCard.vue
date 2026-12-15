<script setup lang="ts">
import type { GradeDistributionDTO } from '#shared/types/domain'

const props = defineProps<{
  grades: GradeDistributionDTO[]
}>()

const { t } = useLocale()
const { formatMoney } = useFormatters()

const maxStudents = computed(() =>
  Math.max(1, ...props.grades.map(g => g.studentCount)),
)

function gradeLink(grade: string): string {
  if (grade === 'Unassigned')
    return '/admin/students?classId=none&status=active'
  return `/admin/documents?grade=${encodeURIComponent(grade)}`
}
</script>

<template>
  <Card class="motion-card flex h-full flex-col">
    <CardHeader class="flex flex-row items-center justify-between gap-2 pb-3">
      <div>
        <CardTitle class="text-base">
          {{ t('dashboard.gradeDistribution') }}
        </CardTitle>
        <CardDescription>
          {{ t('dashboard.gradeDistributionDesc') }}
        </CardDescription>
      </div>
      <Button variant="ghost" size="sm" as-child>
        <NuxtLink to="/admin/documents">
          {{ t('nav.documents') }}
          <Icon name="i-lucide-arrow-right" class="ml-1 size-3.5" />
        </NuxtLink>
      </Button>
    </CardHeader>

    <CardContent class="flex-1 space-y-2.5">
      <NuxtLink
        v-for="item in grades"
        :key="item.grade"
        :to="gradeLink(item.grade)"
        class="group block space-y-1 rounded-md p-1.5 transition-colors hover:bg-muted/50"
      >
        <div class="flex items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2">
            <span class="font-medium group-hover:text-primary">
              {{ item.grade }}
            </span>
            <Badge variant="outline" class="h-5 px-1.5 text-[10px] font-normal tabular-nums">
              {{ item.documentCount }} doc(s)
            </Badge>
          </div>
          <div class="flex items-center gap-2 text-muted-foreground tabular-nums">
            <span>{{ item.studentCount }} student(s)</span>
            <span v-if="item.monthlyExpected > 0" class="font-semibold text-foreground">
              {{ formatMoney(item.monthlyExpected, 'USD') }}
            </span>
          </div>
        </div>
        <MotionProgressBar
          :value="item.studentCount"
          :max="maxStudents"
          :tone="item.grade === 'Unassigned' ? 'amber' : 'primary'"
        />
      </NuxtLink>
    </CardContent>
  </Card>
</template>
