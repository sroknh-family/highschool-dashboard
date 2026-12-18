import tailwindcss from '@tailwindcss/vite'
// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  runtimeConfig: {
    // Server-only secrets (never sent to the browser)
    supabaseUrl: '', // NUXT_SUPABASE_URL
    supabaseServiceRoleKey: '', // NUXT_SUPABASE_SERVICE_ROLE_KEY
    telegramClientId: '', // NUXT_TELEGRAM_CLIENT_ID
    telegramClientSecret: '', // NUXT_TELEGRAM_CLIENT_SECRET
    telegramBotToken: '', // NUXT_TELEGRAM_BOT_TOKEN
    telegramWebhookSecret: '', // NUXT_TELEGRAM_WEBHOOK_SECRET
    sessionSecret: '', // NUXT_SESSION_SECRET
    appUrl: '', // NUXT_APP_URL
    initialAdminTelegramId: '', // NUXT_INITIAL_ADMIN_TELEGRAM_ID
    paywayMerchantId: '', // NUXT_PAYWAY_MERCHANT_ID (server falls back to PAYWAY_MERCHANT_ID)
    paywayApiKey: '', // NUXT_PAYWAY_API_KEY (server falls back to PAYWAY_API_KEY)
    paywayEnv: '', // NUXT_PAYWAY_ENV (server falls back to PAYWAY_ENV)
    abaPaywayMerchantId: '', // NUXT_ABA_PAYWAY_MERCHANT_ID
    abaPaywayApiKey: '', // NUXT_ABA_PAYWAY_API_KEY
    abaPaywayApiUrl: '', // NUXT_ABA_PAYWAY_API_URL
    abaPaywayRsaPublicKey: '', // NUXT_ABA_PAYWAY_RSA_PUBLIC_KEY
    abaPaywayRsaPrivateKey: '', // NUXT_ABA_PAYWAY_RSA_PRIVATE_KEY

    // Public (accessible on client too)
    public: {
      telegramClientId: '', // NUXT_PUBLIC_TELEGRAM_CLIENT_ID
    },
  },

  devtools: { enabled: false },
  $development: {
    devtools: { enabled: true },
  },
  sourcemap: false,

  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    layoutTransition: { name: 'layout', mode: 'out-in' },
  },

  css: ['~/assets/css/tailwind.css'],
  vite: {
    plugins: [tailwindcss()],
  },

  components: [
    {
      path: '~/components',
      extensions: ['.vue'],
    },
  ],

  modules: [
    'shadcn-nuxt',
    '@vueuse/nuxt',
    '@nuxt/eslint',
    '@nuxt/icon',
    '@nuxtjs/color-mode',
    '@nuxt/fonts',
  ],

  shadcn: {
    /**
     * Prefix for all the imported component
     */
    prefix: '',
    /**
     * Directory that the component lives in.
     * @default "~/components/ui"
     */
    componentDir: '~/components/ui',
  },

  colorMode: {
    classSuffix: '',
  },

  eslint: {
    config: {
      standalone: false,
    },
  },

  fonts: {
    families: [
      { name: 'Geist', provider: 'google', weights: [400, 500, 600, 700] },
      { name: 'Noto Sans Khmer', provider: 'google', weights: [400, 500, 600, 700] },
    ],
    defaults: {
      weights: [300, 400, 500, 600, 700, 800],
    },
  },

  imports: {
    dirs: ['./lib'],
  },

  compatibilityDate: '2026-03-13',

  nitro: {
    preset: 'cloudflare_module',
    experimental: {
      websocket: true,
    },
  },
})
