<script setup lang="ts">
import { navMenu } from '~/constants/menus'

const { user, logout } = useAuth()
const { t } = useLocale()
const { sidebarConfig } = useAppearance()

const displayUser = computed(() => ({
  name: user.value?.name || 'Teacher',
  email: user.value?.username ? `@${user.value.username}` : '',
  avatar: user.value?.photoUrl || '',
}))
</script>

<template>
  <Sidebar
    :collapsible="sidebarConfig.collapsible"
    :side="sidebarConfig.side"
    :variant="sidebarConfig.variant"
  >
    <SidebarHeader class="motion-reveal-fade">
      <LayoutSidebarNavHeader />
      <LayoutQuickSearch />
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup
        v-for="(section, idx) in navMenu"
        :key="section.heading"
        class="motion-reveal"
        :style="idx > 0 ? { animationDelay: `${idx * 35}ms` } : undefined"
      >
        <SidebarGroupLabel v-if="section.headingKey || section.heading">
          {{ section.headingKey ? t(section.headingKey) : section.heading }}
        </SidebarGroupLabel>
        <LayoutSidebarNavLink
          v-for="item in section.items"
          :key="item.link"
          :item="item"
        />
      </SidebarGroup>
    </SidebarContent>
    <SidebarFooter class="motion-reveal-fade">
      <LayoutSidebarNavFooter :user="displayUser" @logout="logout" />
    </SidebarFooter>
    <SidebarRail />
  </Sidebar>
</template>
