<script setup lang="ts">
import { useSidebar } from '~/components/ui/sidebar'

const props = defineProps<{
  user: {
    name: string
    email: string
    avatar: string
  }
}>()

const emit = defineEmits<{ logout: [] }>()

const { isMobile } = useSidebar()
const showAppearance = ref(false)

const initials = computed(() =>
  props.user.name
    .split(' ')
    .filter(Boolean)
    .map(part => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'T',
)
</script>

<template>
  <SidebarMenu>
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <SidebarMenuButton
            size="lg"
            class="motion-pill pressable group data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
          >
            <Avatar class="size-8 rounded-lg motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105">
              <AvatarImage v-if="props.user.avatar" :src="props.user.avatar" :alt="props.user.name" />
              <AvatarFallback class="rounded-lg">
                {{ initials }}
              </AvatarFallback>
            </Avatar>
            <div class="grid flex-1 text-left text-sm leading-tight">
              <span class="truncate font-semibold">{{ props.user.name }}</span>
              <span class="truncate text-xs text-muted-foreground">{{ props.user.email }}</span>
            </div>
            <Icon name="i-lucide-chevrons-up-down" class="ml-auto size-4 motion-safe:transition-transform motion-safe:duration-200 group-data-[state=open]:scale-110" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          class="w-(--reka-dropdown-menu-trigger-width) min-w-56 rounded-lg"
          :side="isMobile ? 'bottom' : 'right'"
          align="end"
        >
          <DropdownMenuLabel class="p-0 font-normal">
            <div class="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
              <Avatar class="size-8 rounded-lg">
                <AvatarImage v-if="props.user.avatar" :src="props.user.avatar" :alt="props.user.name" />
                <AvatarFallback class="rounded-lg">
                  {{ initials }}
                </AvatarFallback>
              </Avatar>
              <div class="grid flex-1 text-left text-sm leading-tight">
                <span class="truncate font-semibold">{{ props.user.name }}</span>
                <span class="truncate text-xs text-muted-foreground">{{ props.user.email }}</span>
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="motion-row pressable" @click="showAppearance = true">
            <Icon name="i-lucide-paintbrush" />
            Appearance
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="motion-row pressable" @click="emit('logout')">
            <Icon name="i-lucide-log-out" />
            Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  </SidebarMenu>

  <Dialog v-model:open="showAppearance">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Appearance</DialogTitle>
        <DialogDescription class="text-xs text-muted-foreground">
          Customize accent color, density, and light/dark mode.
        </DialogDescription>
      </DialogHeader>
      <LayoutAppearanceSettings />
    </DialogContent>
  </Dialog>
</template>
