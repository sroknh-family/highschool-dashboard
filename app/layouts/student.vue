<script setup lang="ts">
import { studentLink, studentLogout, studentView } from '~/utils/studentNavigation'

/**
 * student layout – desktop rail, mobile bottom navigation, and background auth/settings sync.
 */
const { user, refresh, logout } = useAuth()
provide(studentLogout, logout)
const { settings, refreshSettings } = useSchoolSettings()
const { s } = useStudentCopy()
const { locale } = useLocale()
const route = useRoute()
const current = computed(() => studentView(route.query.tab, route.query.payway_tran))
const links = [
  { view: 'home', icon: 'house' },
  { view: 'classes', icon: 'book-open' },
  { view: 'schedule', icon: 'calendar-days' },
  { view: 'tuition', icon: 'wallet' },
  { view: 'profile', icon: 'circle-user-round' },
] as const
const shortcuts = [
  { view: 'notices', icon: 'bell' },
  { view: 'documents', icon: 'library-big' },
] as const
const desktopLinks = [...links.slice(0, 4), ...shortcuts, links[4]!]

onMounted(() => {
  void refreshSettings()
})

useLiveTopics(['settings'], () => {
  void refreshSettings(true)
})

useLiveAuthChanged(async () => {
  await refresh()
  if (!user.value) {
    await navigateTo('/login')
    return
  }
  if (user.value.status === 'rejected') {
    await navigateTo('/403')
    return
  }
  if (user.value.status === 'pending') {
    await navigateTo('/pending')
    return
  }
  if (user.value.role === 'admin') {
    await navigateTo('/admin')
  }
})
</script>

<template>
  <div class="student-shell min-h-svh overflow-x-clip bg-background text-foreground" :lang="locale">
    <a href="#student-content" class="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-3">
      {{ s('skip') }}
    </a>
    <div class="mx-auto grid min-h-svh w-full max-w-[1440px] lg:grid-cols-[224px_minmax(0,1fr)]">
      <aside class="sticky top-0 hidden h-svh flex-col border-r bg-card px-4 py-7 lg:flex">
        <NuxtLink :to="studentLink('home')" class="pressable mb-9 flex min-w-0 items-center gap-3 px-2 font-semibold">
          <img v-if="settings.logo_url" :src="settings.logo_url" alt="" class="size-10 shrink-0 rounded-xl border object-cover">
          <span v-else class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Icon name="i-lucide-graduation-cap" class="size-5" />
          </span>
          <span class="min-w-0 break-words leading-snug">{{ settings.school_name }}</span>
        </NuxtLink>

        <nav class="grid gap-1" :aria-label="s('menu')">
          <NuxtLink
            v-for="link in desktopLinks"
            :key="link.view"
            :to="studentLink(link.view)"
            :aria-current="current === link.view ? 'page' : undefined"
            class="motion-pill pressable flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-accent"
            :class="current === link.view ? 'bg-accent font-semibold text-accent-foreground' : 'text-muted-foreground'"
          >
            <Icon :name="`i-lucide-${link.icon}`" class="size-[18px] shrink-0" />
            {{ s(link.view) }}
          </NuxtLink>
        </nav>
      </aside>

      <div class="min-w-0">
        <header class="sticky top-0 z-20 border-b bg-card">
          <div class="mx-auto flex min-h-16 max-w-[1100px] items-center justify-between gap-2 px-4 sm:px-7 xl:px-10">
            <NuxtLink :to="studentLink('home')" class="pressable flex min-w-0 items-center gap-2.5 font-semibold lg:hidden">
              <img v-if="settings.logo_url" :src="settings.logo_url" alt="" class="size-8 shrink-0 rounded-lg border object-cover">
              <span v-else class="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Icon name="i-lucide-graduation-cap" class="size-[18px]" />
              </span>
              <span class="truncate">{{ settings.school_name }}</span>
            </NuxtLink>
            <Transition name="fade-swap" mode="out-in">
              <span :key="current" class="hidden text-sm font-medium text-muted-foreground lg:block">{{ s(current) }}</span>
            </Transition>
            <div class="flex shrink-0 gap-1">
              <NuxtLink
                v-for="link in shortcuts"
                :key="link.view"
                :to="studentLink(link.view)"
                :aria-label="s(link.view)"
                :aria-current="current === link.view ? 'page' : undefined"
                :title="s(link.view)"
                class="motion-pill pressable grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                :class="{ 'bg-accent text-accent-foreground': current === link.view }"
              >
                <Icon :name="`i-lucide-${link.icon}`" class="size-5" />
              </NuxtLink>
            </div>
          </div>
        </header>

        <main id="student-content" tabindex="-1" class="mx-auto w-full max-w-[1100px] px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-7 sm:pt-8 lg:pb-10 xl:px-10">
          <slot />
        </main>
      </div>
    </div>

    <nav class="fixed inset-x-0 bottom-0 z-20 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" :aria-label="s('menu')">
      <div class="mx-auto grid max-w-xl grid-cols-5 gap-0.5 px-1 py-1">
        <NuxtLink
          v-for="link in links"
          :key="link.view"
          :to="studentLink(link.view)"
          :aria-current="current === link.view ? 'page' : undefined"
          class="motion-pill pressable flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-center text-[11px] leading-tight font-medium text-muted-foreground hover:bg-accent"
          :class="{ 'bg-accent font-semibold text-accent-foreground': current === link.view }"
        >
          <Icon :name="`i-lucide-${link.icon}`" class="size-5 shrink-0" />
          {{ s(link.view) }}
        </NuxtLink>
      </div>
    </nav>
  </div>
</template>

<style>
.student-shell {
  --background: #f7f8fc;
  --foreground: #182230;
  --card: #fff;
  --card-foreground: #182230;
  --primary: #3455db;
  --primary-foreground: #fff;
  --accent: #e8edff;
  --accent-foreground: #2441b6;
  --muted: #eef1f7;
  --muted-foreground: #526078;
  --border: #e0e5ef;
  --input: #d4dceb;
  --ring: #3455db;
  font-family: "Geist", "Noto Sans Khmer", Arial, sans-serif;
}

.student-shell :is(a, button, select):focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}

.student-shell:lang(km) {
  font-family: "Noto Sans Khmer", "Geist", Arial, sans-serif;
  line-height: 1.7;
}

.dark .student-shell {
  --background: #111726;
  --foreground: #eef2ff;
  --card: #192235;
  --card-foreground: #eef2ff;
  --primary: #a7b7ff;
  --primary-foreground: #12214f;
  --accent: #27375f;
  --accent-foreground: #dce4ff;
  --muted: #222e46;
  --muted-foreground: #b1bfd6;
  --border: #323e58;
  --input: #435170;
  --ring: #a7b7ff;
}

.student-surface {
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--card);
}

.student-tone[data-tone="blue"] { background: #e8edff; color: #2d48b4; }
.student-tone[data-tone="violet"] { background: #f0e9fc; color: #64419d; }
.student-tone[data-tone="mint"] { background: #e4f6ed; color: #196242; }
.student-tone[data-tone="peach"] { background: #fceede; color: #8a431e; }
.dark .student-tone[data-tone="blue"] { background: #2c4081; color: #e8edff; }
.dark .student-tone[data-tone="violet"] { background: #45345e; color: #f0e9fc; }
.dark .student-tone[data-tone="mint"] { background: #224f43; color: #e4f6ed; }
.dark .student-tone[data-tone="peach"] { background: #573d32; color: #fceede; }
</style>
