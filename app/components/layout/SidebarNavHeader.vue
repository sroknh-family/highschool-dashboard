<script setup lang="ts">
const { settings } = useSchoolSettings()
const { t } = useLocale()
</script>

<template>
  <SidebarMenu>
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" as-child class="motion-pill pressable group">
        <NuxtLink to="/admin">
          <div class="aspect-square size-8 flex items-center justify-center overflow-hidden rounded-lg bg-sidebar-primary text-sidebar-primary-foreground motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105">
            <Transition name="fade-swap" mode="out-in">
              <img
                v-if="settings.logo_url"
                key="logo"
                :src="settings.logo_url"
                alt="Logo"
                class="size-full object-cover"
              >
              <Icon v-else key="fallback" name="i-lucide-graduation-cap" class="size-4" />
            </Transition>
          </div>
          <div class="grid flex-1 text-left text-sm leading-tight">
            <span class="truncate font-semibold">{{ settings.school_name || 'Class Manager' }}</span>
            <span class="truncate text-xs text-muted-foreground">{{ settings.academic_year || t('brand.subtitle') }}</span>
          </div>
        </NuxtLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  </SidebarMenu>
</template>
