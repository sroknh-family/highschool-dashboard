<script setup lang="ts">
import type { AdminSummaryDTO, ClassDTO, StudentDTO } from '#shared/types/domain'
import type { AdminNavItem } from '~/types/nav'
import { navMenu } from '~/constants/menus'

const { modifierLabel } = useShortcutModifier()
const { t } = useLocale()
const { formatClassLabel } = useFormatters()

const openCommand = ref(false)
const router = useRouter()
const nuxtApp = useNuxtApp()

const summaryPayload = useNuxtData<AdminSummaryDTO>('admin-summary')
const studentsPayload = useNuxtData<StudentDTO[]>('admin-students')
const classesPayload = useNuxtData<ClassDTO[]>('admin-classes')

const pendingApprovalsCount = computed(() => summaryPayload.data.value?.pendingApprovals ?? 0)
const unpaidAlertsCount = computed(() => summaryPayload.data.value?.alertCount ?? 0)
const quickStudents = computed(() => studentsPayload.data.value ?? [])
const quickClasses = computed(() => classesPayload.data.value ?? [])

let loadedQuickData = false
watch(openCommand, async (isOpen) => {
  if (!isOpen || loadedQuickData)
    return
  loadedQuickData = true
  let hadError = false
  const tasks: Promise<unknown>[] = []
  if (!studentsPayload.data.value) {
    tasks.push(
      $fetch<StudentDTO[]>('/api/students')
        .then((res) => {
          nuxtApp.payload.data['admin-students'] = res
          studentsPayload.data.value = res
        })
        .catch(() => {
          hadError = true
        }),
    )
  }
  if (!classesPayload.data.value) {
    tasks.push(
      $fetch<ClassDTO[]>('/api/classes')
        .then((res) => {
          nuxtApp.payload.data['admin-classes'] = res
          classesPayload.data.value = res
        })
        .catch(() => {
          hadError = true
        }),
    )
  }
  if (tasks.length > 0)
    await Promise.all(tasks)
  if (hadError)
    loadedQuickData = false
})

useCommandShortcut('k', () => {
  openCommand.value = !openCommand.value
})

const navItems = computed<AdminNavItem[]>(() => {
  return navMenu.flatMap(group => group.items)
})

function getLabel(item: AdminNavItem): string {
  return item.labelKey ? t(item.labelKey) : item.title
}

function handleSelectLink(link: string) {
  router.push(link)
  openCommand.value = false
}
</script>

<template>
  <SidebarMenuButton as-child :tooltip="t('nav.quickJump')">
    <Button variant="outline" size="sm" class="motion-pill pressable group text-xs" @click="openCommand = !openCommand">
      <Icon name="i-lucide-search" class="motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105" />
      <span class="font-normal group-data-[collapsible=icon]:hidden">{{ t('nav.quickJump') }}</span>
      <div class="ml-auto flex items-center space-x-0.5 group-data-[collapsible=icon]:hidden">
        <Kbd>{{ modifierLabel }}</Kbd>
        <Kbd>K</Kbd>
      </div>
    </Button>
  </SidebarMenuButton>

  <CommandDialog v-model:open="openCommand">
    <CommandInput :placeholder="t('nav.searchPlaceholder')" />
    <CommandList>
      <CommandEmpty>{{ t('nav.noResults') }}</CommandEmpty>
      <CommandGroup :heading="t('nav.navigation')">
        <CommandItem
          v-for="item in navItems"
          :key="item.link"
          :value="`${item.title} ${getLabel(item)}`"
          class="motion-row pressable gap-2"
          @select="handleSelectLink(item.link)"
        >
          <Icon v-if="item.icon" :name="item.icon" />
          <span class="flex-1">{{ getLabel(item) }}</span>
          <Transition name="fade-swap" mode="out-in">
            <Badge
              v-if="item.badgeKey === 'pendingApprovals' && pendingApprovalsCount > 0"
              :key="`approvals-${pendingApprovalsCount}`"
              variant="destructive"
              class="h-5 min-w-5 justify-center px-1.5 text-[11px] tabular-nums"
            >
              {{ pendingApprovalsCount }}
            </Badge>
            <Badge
              v-else-if="item.badgeKey === 'unpaidAlerts' && unpaidAlertsCount > 0"
              :key="`alerts-${unpaidAlertsCount}`"
              variant="secondary"
              class="h-5 min-w-5 justify-center px-1.5 text-[11px] tabular-nums"
            >
              {{ unpaidAlertsCount }}
            </Badge>
          </Transition>
        </CommandItem>
      </CommandGroup>

      <CommandGroup v-if="quickStudents.length > 0" :heading="t('nav.students')">
        <CommandItem
          v-for="stu in quickStudents"
          :key="stu.id"
          :value="`student ${stu.full_name} ${stu.student_code || ''} ${stu.linkedUser?.username || ''}`"
          class="motion-row pressable gap-2"
          @select="handleSelectLink(`/admin/students/${stu.id}`)"
        >
          <Icon name="i-lucide-user" class="text-muted-foreground" />
          <span class="flex-1 truncate">{{ stu.full_name }}</span>
          <span v-if="stu.student_code" class="font-mono text-[11px] text-muted-foreground">
            {{ stu.student_code }}
          </span>
        </CommandItem>
      </CommandGroup>

      <CommandGroup v-if="quickClasses.length > 0" :heading="t('nav.classes')">
        <CommandItem
          v-for="cls in quickClasses"
          :key="cls.id"
          :value="`class ${formatClassLabel(cls)} ${cls.teacher_name}`"
          class="motion-row pressable gap-2"
          @select="handleSelectLink(`/admin/payments?classId=${cls.id}`)"
        >
          <Icon name="i-lucide-book-open" class="text-muted-foreground" />
          <span class="flex-1 truncate">{{ formatClassLabel(cls) }}</span>
          <span class="text-[11px] text-muted-foreground">{{ t('classes.payments') }}</span>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>
