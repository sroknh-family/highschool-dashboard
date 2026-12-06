<script setup lang="ts">
</script>

<template>
  <SidebarProvider>
    <LayoutAppSidebar />
    <SidebarInset class="min-w-0 overflow-x-clip">
      <LayoutHeader>
        <MotionLiveIndicator />
      </LayoutHeader>
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="@container/main min-w-0 grow p-4 lg:p-6">
          <slot />
        </div>
      </div>
    </SidebarInset>
  </SidebarProvider>
</template>

<style scoped>

</style>
