import type { UserRole, UserStatus, WsServerMessage } from '#shared/types/domain'
import type { LocalPeerEntry } from '../utils/realtime'
import { createClient } from '@supabase/supabase-js'
import { isAllowedOrigin, verifySessionToken } from '../utils/authGuard'
import {
  deliverEventToPeer,
  extractBroadcastFromPhoenixFrame,
  parseCookieValue,
  REALTIME_CHANNEL,
  registerLocalPeer,
  unregisterLocalPeer,
} from '../utils/realtime'

interface WsRuntimeEnv {
  appUrl: string
  sessionSecret: string
  supabaseUrl: string
  supabaseServiceRoleKey: string
}

interface UpstreamState {
  upstream: WebSocket | null
  ref: number
  joined: boolean
  joinTimer: ReturnType<typeof setTimeout> | null
}

const peerStateMap = new Map<string, { entry: LocalPeerEntry, upstreamState: UpstreamState }>()

function resolveWsConfig(peer: unknown): WsRuntimeEnv {
  const internalEnv = ((peer as { _internal?: { cfEnv?: Record<string, unknown> } })?._internal?.cfEnv
    ?? (globalThis as { __env__?: Record<string, unknown> }).__env__
    ?? {}) as Record<string, unknown>

  let runtimeCfg: Partial<{ appUrl: string, sessionSecret: string, supabaseUrl: string, supabaseServiceRoleKey: string }> = {}
  try {
    runtimeCfg = useRuntimeConfig()
  }
  catch {
    runtimeCfg = {}
  }

  const pick = (envKey: string, cfgKey: keyof typeof runtimeCfg): string => {
    const fromCf = internalEnv[envKey]
    if (typeof fromCf === 'string' && fromCf.trim())
      return fromCf.trim()
    const fromCfg = runtimeCfg[cfgKey]
    if (typeof fromCfg === 'string' && fromCfg.trim())
      return fromCfg.trim()
    return ''
  }

  return {
    appUrl: pick('NUXT_APP_URL', 'appUrl'),
    sessionSecret: pick('NUXT_SESSION_SECRET', 'sessionSecret'),
    supabaseUrl: pick('NUXT_SUPABASE_URL', 'supabaseUrl'),
    supabaseServiceRoleKey: pick('NUXT_SUPABASE_SERVICE_ROLE_KEY', 'supabaseServiceRoleKey'),
  }
}

function cleanupPeer(peerId: string) {
  const state = peerStateMap.get(peerId)
  if (state) {
    if (state.upstreamState.joinTimer) {
      clearTimeout(state.upstreamState.joinTimer)
      state.upstreamState.joinTimer = null
    }
    if (state.upstreamState.upstream) {
      try {
        state.upstreamState.upstream.close()
      }
      catch {}
      state.upstreamState.upstream = null
    }
    state.upstreamState.joined = false
    peerStateMap.delete(peerId)
  }
  unregisterLocalPeer(peerId)
}

export default defineWebSocketHandler({
  async open(peer) {
    const cfg = resolveWsConfig(peer)
    if (!cfg.sessionSecret || !cfg.supabaseUrl || !cfg.supabaseServiceRoleKey) {
      peer.close(4500, 'Server unavailable')
      return
    }

    const origin = peer.request?.headers?.get('origin') || undefined
    const host = peer.request?.headers?.get('host') || ''
    if (origin && !isAllowedOrigin('POST', origin, undefined, cfg.appUrl, host)) {
      peer.close(4403, 'Invalid origin')
      return
    }

    const cookieHeader = peer.request?.headers?.get('cookie')
    const token = parseCookieValue(cookieHeader, 'session')
    if (!token) {
      peer.close(4401, 'Unauthorized')
      return
    }

    const secretBytes = new TextEncoder().encode(cfg.sessionSecret)
    const session = await verifySessionToken(token, secretBytes)
    if (!session) {
      peer.close(4401, 'Unauthorized')
      return
    }

    const supabase = createClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const { data: user, error } = await supabase
      .from('app_users')
      .select('id, role, status')
      .eq('id', session.userId)
      .maybeSingle()

    if (error || !user || user.status === 'rejected') {
      peer.close(4403, 'Forbidden')
      return
    }

    const role = user.role as UserRole
    const status = user.status as UserStatus
    const entry = registerLocalPeer(peer, {
      userId: user.id,
      role,
      status,
      onRevoke: () => cleanupPeer(peer.id),
    })

    const upstreamState: UpstreamState = { upstream: null, ref: 1, joined: false, joinTimer: null }
    peerStateMap.set(peer.id, { entry, upstreamState })

    const wsBase = cfg.supabaseUrl.replace(/^http/i, 'ws').replace(/\/+$/, '')
    const realtimeWsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.supabaseServiceRoleKey)}&vsn=1.0.0`
    let upstreamInitFailed = false

    const notifyUpstreamState = (upstreamOk: boolean) => {
      if (!peerStateMap.has(peer.id))
        return
      const statusMsg: WsServerMessage = {
        type: 'pong',
        ts: Date.now(),
        upstreamOk,
      }
      try {
        peer.send(JSON.stringify(statusMsg))
      }
      catch {}
    }

    try {
      const upstream = new WebSocket(realtimeWsUrl)
      upstreamState.upstream = upstream

      let joinSent = false
      const sendJoin = () => {
        if (joinSent || !peerStateMap.has(peer.id))
          return
        joinSent = true
        const joinFrame = {
          topic: `realtime:${REALTIME_CHANNEL}`,
          event: 'phx_join',
          payload: {
            config: {
              broadcast: { self: false, ack: false },
              private: false,
            },
          },
          ref: String(upstreamState.ref++),
        }
        try {
          upstream.send(JSON.stringify(joinFrame))
        }
        catch {}
      }

      upstreamState.joinTimer = setTimeout(() => {
        upstreamState.joinTimer = null
        if (!upstreamState.joined) {
          notifyUpstreamState(false)
        }
      }, 8_000)

      upstream.addEventListener('open', sendJoin)
      if (upstream.readyState === 1) {
        sendJoin()
      }

      upstream.addEventListener('message', (ev) => {
        const current = peerStateMap.get(peer.id)
        if (!current)
          return
        const raw = String(ev.data)
        try {
          const frame = JSON.parse(raw) as { event?: string, topic?: string, payload?: { status?: string } }
          if (frame?.event === 'phx_reply' && frame?.topic === `realtime:${REALTIME_CHANNEL}`) {
            if (current.upstreamState.joinTimer) {
              clearTimeout(current.upstreamState.joinTimer)
              current.upstreamState.joinTimer = null
            }
            if (frame.payload?.status === 'ok') {
              current.upstreamState.joined = true
              notifyUpstreamState(true)
            }
            else if (frame.payload?.status === 'error') {
              current.upstreamState.joined = false
              notifyUpstreamState(false)
            }
            return
          }
        }
        catch {}

        const payload = extractBroadcastFromPhoenixFrame(raw)
        if (payload) {
          deliverEventToPeer(current.entry, payload)
        }
      })

      const handleUpstreamDisconnect = () => {
        const current = peerStateMap.get(peer.id)
        if (!current)
          return
        if (current.upstreamState.joinTimer) {
          clearTimeout(current.upstreamState.joinTimer)
          current.upstreamState.joinTimer = null
        }
        current.upstreamState.joined = false
        current.upstreamState.upstream = null
        notifyUpstreamState(false)
      }

      upstream.addEventListener('close', handleUpstreamDisconnect)
      upstream.addEventListener('error', handleUpstreamDisconnect)
    }
    catch {
      // Offline / constrained dev sandbox: local in-process peer fan-out still works
      upstreamInitFailed = true
    }

    const readyMsg: WsServerMessage = {
      type: 'ready',
      role,
      status,
      serverTime: new Date().toISOString(),
      ...(upstreamInitFailed ? { upstreamOk: false } : {}),
    }
    peer.send(JSON.stringify(readyMsg))
  },

  message(peer, message) {
    let parsed: { type?: string } | null = null
    try {
      parsed = JSON.parse(message.text()) as { type?: string }
    }
    catch {
      return
    }

    if (parsed?.type !== 'ping')
      return

    const state = peerStateMap.get(peer.id)
    if (state?.upstreamState.upstream && state.upstreamState.upstream.readyState === 1) {
      try {
        state.upstreamState.upstream.send(JSON.stringify({
          topic: 'phoenix',
          event: 'heartbeat',
          payload: {},
          ref: String(state.upstreamState.ref++),
        }))
      }
      catch {}
    }

    const pongMsg: WsServerMessage = {
      type: 'pong',
      ts: Date.now(),
      upstreamOk: Boolean(state?.upstreamState.joined && state?.upstreamState.upstream?.readyState === 1),
    }
    peer.send(JSON.stringify(pongMsg))
  },

  close(peer) {
    cleanupPeer(peer.id)
  },

  error(peer) {
    cleanupPeer(peer.id)
  },
})
