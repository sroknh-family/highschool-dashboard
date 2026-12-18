<script setup lang="ts">
import type { AdminSummaryDTO } from '#shared/types/domain'
import type { SidebarMenuButtonVariants } from '~/components/ui/sidebar'
import type { AdminNavItem } from '~/types/nav'
import { useSidebar } from '~/components/ui/sidebar'

const props = withDefaults(defineProps<{
  item: AdminNavItem
  size?: SidebarMenuButtonVariants['size']
}>(), {
  size: 'default',
})

const { setOpenMobile } = useSidebar()
const { t } = useLocale()
const route = useRoute()

const summaryPayload = useNuxtData<AdminSummaryDTO>('admin-summary')
const pendingApprovalsCount = computed(() => summaryPayload.data.value?.pendingApprovals ?? 0)
const unpaidAlertsCount = computed(() => summaryPayload.data.value?.alertCount ?? 0)
const label = computed(() => (props.item.labelKey ? t(props.item.labelKey) : props.item.title))
const isActive = computed(() => {
  if (props.item.link === '/admin')
    return route.path === '/admin'
  return route.path === props.item.link || route.path.startsWith(`${props.item.link}/`)
})
</script>

<template>
  <SidebarMenu>
    <SidebarMenuItem>
      <SidebarMenuButton as-child :tooltip="label" :size="size" :data-active="isActive">
        <NuxtLink
          :to="item.link"
          class="motion-pill pressable group"
          @mouseenter="prefetchRouteData(item.link)"
          @focus="prefetchRouteData(item.link)"
          @click="setOpenMobile(false)"
        >
          <Icon :name="item.icon || ''" class="motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105" />
          <span class="truncate">{{ label }}</span>
          <Transition name="fade-swap" mode="out-in">
            <Badge
              v-if="item.badgeKey === 'pendingApprovals' && pendingApprovalsCount > 0"
              :key="`approvals-${pendingApprovalsCount}`"
              variant="destructive"
              class="ml-auto h-5 min-w-5 justify-center px-1.5 text-[11px] tabular-nums"
            >
              {{ pendingApprovalsCount }}
            </Badge>
            <Badge
              v-else-if="item.badgeKey === 'unpaidAlerts' && unpaidAlertsCount > 0"
              :key="`alerts-${unpaidAlertsCount}`"
              variant="secondary"
              class="ml-auto h-5 min-w-5 justify-center px-1.5 text-[11px] tabular-nums"
            >
              {{ unpaidAlertsCount }}
            </Badge>
          </Transition>
        </NuxtLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  </SidebarMenu>
</template>
