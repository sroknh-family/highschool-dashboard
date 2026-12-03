<script setup lang="ts">
export type IllustrationName
  = | 'all-paid'
    | 'alert'
    | 'waiting'
    | 'telegram'
    | 'empty-docs'
    | 'empty-announcements'
    | 'empty-approvals'
    | 'empty-students'

const props = withDefaults(defineProps<{
  name: IllustrationName
  size?: 'sm' | 'md' | 'lg'
}>(), {
  size: 'md',
})

const sizeClass = computed(() => {
  if (props.size === 'sm')
    return 'size-5'
  if (props.size === 'lg')
    return 'size-16'
  return 'size-12'
})
</script>

<template>
  <div class="inline-flex shrink-0 items-center justify-center" :class="sizeClass" aria-hidden="true">
    <!-- Compact warning triangle for inline alert banners -->
    <svg
      v-if="name === 'alert'"
      viewBox="0 0 24 24"
      fill="none"
      class="size-full text-current"
    >
      <circle
        cx="12"
        cy="13"
        r="9"
        class="animate-svg-pulse-ring fill-destructive/15"
      />
      <path
        d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M12 9v4"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
      <circle cx="12" cy="17" r="1" fill="currentColor" />
    </svg>

    <!-- All paid checkmark circle -->
    <svg
      v-else-if="name === 'all-paid'"
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-emerald-500"
    >
      <circle
        cx="32"
        cy="32"
        r="24"
        class="animate-svg-pulse-ring fill-emerald-500/15"
      />
      <circle
        cx="32"
        cy="32"
        r="22"
        class="fill-emerald-500/10 stroke-emerald-500/40"
        stroke-width="2"
      />
      <path
        d="M21.5 32.5 28.5 39.5 43 25"
        stroke="currentColor"
        stroke-width="3.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        style="--svg-length: 36"
        class="animate-svg-draw"
      />
    </svg>

    <!-- Waiting for approval clock -->
    <svg
      v-else-if="name === 'waiting'"
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-amber-500"
    >
      <circle
        cx="32"
        cy="32"
        r="24"
        class="animate-svg-pulse-ring fill-amber-500/15"
      />
      <circle
        cx="32"
        cy="32"
        r="22"
        class="fill-amber-500/10 stroke-amber-500/60"
        stroke-width="2"
      />
      <path
        d="M32 20v12l7.5 4.5"
        stroke="currentColor"
        stroke-width="2.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        style="--svg-length: 24"
        class="animate-svg-draw"
      />
    </svg>

    <!-- Telegram login paper plane -->
    <svg
      v-else-if="name === 'telegram'"
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-primary"
    >
      <rect
        x="8"
        y="8"
        width="48"
        height="48"
        rx="16"
        class="fill-primary/10 stroke-primary/25"
        stroke-width="1.5"
      />
      <g class="animate-svg-float">
        <path
          d="M45 20 18.5 30.8c-1.2.5-1.1 2.2.1 2.6l6.7 2.1 2.5 7.5c.3.9 1.5 1.1 2.1.4l3.8-4.2 6.8 5c.9.7 2.2.2 2.4-.9L46.8 21.7c.2-1.1-.8-2.1-1.8-1.7Z"
          class="fill-primary/15 stroke-primary"
          stroke-width="2"
          stroke-linejoin="round"
        />
        <path
          d="m25.3 35.5 14-10.5-10.1 12.6"
          class="stroke-primary"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
    </svg>

    <!-- Empty documents stack -->
    <svg
      v-else-if="name === 'empty-docs'"
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-muted-foreground"
    >
      <circle cx="32" cy="32" r="24" class="fill-muted/60" />
      <g class="animate-svg-float">
        <rect
          x="20"
          y="16"
          width="24"
          height="32"
          rx="4"
          class="fill-card stroke-border"
          stroke-width="2"
        />
        <path
          d="M25 25h14M25 31h14M25 37h9"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          opacity="0.7"
        />
      </g>
    </svg>

    <!-- Empty announcements megaphone -->
    <svg
      v-else-if="name === 'empty-announcements'"
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-muted-foreground"
    >
      <circle cx="32" cy="32" r="24" class="fill-muted/60" />
      <g class="animate-svg-float">
        <path
          d="M19 30v4a2 2 0 0 0 2 2h4l11 6V22l-11 6h-4a2 2 0 0 0-2 2Z"
          class="fill-card stroke-current"
          stroke-width="2"
          stroke-linejoin="round"
        />
        <path
          d="M41 27c1.8 1.5 2.5 3.2 2.5 5s-.7 3.5-2.5 5"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          opacity="0.75"
        />
      </g>
    </svg>

    <!-- Empty approvals shield -->
    <svg
      v-else-if="name === 'empty-approvals'"
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-emerald-500"
    >
      <circle cx="32" cy="32" r="24" class="fill-emerald-500/10" />
      <path
        d="M32 16 45 21.5V31c0 8.2-5.4 15.2-13 17.5C24.4 46.2 19 39.2 19 31v-9.5L32 16Z"
        class="fill-card stroke-emerald-500/50"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <path
        d="m26 32.5 4 4 8.5-8.5"
        stroke="currentColor"
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        style="--svg-length: 22"
        class="animate-svg-draw"
      />
    </svg>

    <!-- Empty students -->
    <svg
      v-else
      viewBox="0 0 64 64"
      fill="none"
      class="size-full text-muted-foreground"
    >
      <circle cx="32" cy="32" r="24" class="fill-muted/60" />
      <g class="animate-svg-float">
        <circle
          cx="32"
          cy="25"
          r="5.5"
          class="fill-card stroke-current"
          stroke-width="2"
        />
        <path
          d="M21 43c0-5.2 4.9-8.5 11-8.5s11 3.3 11 8.5"
          class="stroke-current"
          stroke-width="2"
          stroke-linecap="round"
        />
      </g>
    </svg>
  </div>
</template>
