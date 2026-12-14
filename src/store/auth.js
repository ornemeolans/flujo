import { create } from 'zustand'
import { api } from '@/sync/api'
import { changesSince, applyRemote, wipeLocal, purgeLocal, onLocalChange } from '@/db'
import { isDemoId } from '@/demo'
import { disablePush } from '@/pwa/push'
import { useStore } from '@/store'

// ─── Persistencia de la sesión (localStorage) ───────────────
const KEY_SESSION = 'flujo.session'
const KEY_SYNC = 'flujo.sync'
// La sesión venció: el aviso sigue al cerrar y abrir la app, hasta volver a entrar
const KEY_EXPIRED = 'flujo.sessionExpired'
const EXPIRED_MESSAGE = 'Sesión vencida, volvé a iniciar sesión'

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch { /* almacenamiento no disponible */ }
}

// cursor:   último seq del servidor ya recibido
// pushedAt: updatedAt local hasta el que ya se subieron cambios
const EMPTY_SYNC = { cursor: 0, pushedAt: 0, lastSyncAt: null }

const session = read(KEY_SESSION, null)

export const useAuth = create((set, get) => ({
  token: session?.token ?? null,
  user: session?.user ?? null,
  syncing: false,
  // Venció la sesión (no la cerró la persona): se avisa hasta volver a entrar
  sessionExpired: !session?.token && read(KEY_EXPIRED, false),
  syncError: !session?.token && read(KEY_EXPIRED, false) ? EXPIRED_MESSAGE : null,
  lastSyncAt: read(KEY_SYNC, EMPTY_SYNC).lastSyncAt,

  async register({ email, password, name }) {
    await startSession(await api('/auth/register', { body: { email, password, name } }))
  },

  async login({ email, password }) {
    await startSession(await api('/auth/login', { body: { email, password } }))
  },

  async loginWithGoogle(credential) {
    await startSession(await api('/auth/google', { body: { credential } }))
  },

  async forgotPassword(email) {
    await api('/auth/forgot-password', { body: { email } })
  },

  // Desde el enlace del email; inicia sesión con la nueva contraseña
  async resetPassword(token, password) {
    await startSession(await api('/auth/reset-password', { body: { token, password } }))
  },

  async verifyEmail(token) {
    await api('/auth/verify-email', { body: { token } })
    await get().refreshUser()
  },

  async resendVerification() {
    await api('/auth/resend-verification', { body: {}, token: get().token })
  },

  // Actualiza los datos del usuario (p. ej. email verificado desde otro dispositivo)
  async refreshUser() {
    const { token } = get()
    if (!token) return
    try {
      // La respuesta trae un token nuevo: la sesión se extiende cada vez que se abre la app
      const { user, token: renewed } = await api('/auth/me', { token })
      if (get().token !== token) return // se cerró o cambió la sesión mientras tanto
      write(KEY_SESSION, { token: renewed ?? token, user })
      set({ user, token: renewed ?? token })
    } catch (e) {
      if (e.status === 401) expireSession()
    }
  },

  // Sube los cambios pendientes y borra los datos de este dispositivo:
  // quedan guardados en la cuenta y vuelven al iniciar sesión.
  async logout({ force = false } = {}) {
    if (!force) {
      await get().syncNow()
      if (get().syncError) throw new Error(`No se pudieron subir los últimos cambios: ${get().syncError}`)
    }
    // Este dispositivo deja de recibir los avisos de la cuenta
    await disablePush(get().token).catch(() => {})
    set({ token: null, user: null, syncError: null, lastSyncAt: null, sessionExpired: false })
    write(KEY_SESSION, null)
    write(KEY_SYNC, null)
    write(KEY_EXPIRED, null)
    await wipeLocal()
    await useStore.getState().refresh()
  },

  // Borra la cuenta y sus datos del servidor, y los datos de este dispositivo
  async deleteAccount() {
    await api('/auth/delete-account', { body: {}, token: get().token })
    await get().logout({ force: true })
  },

  syncNow,
}))

// Los datos locales se conservan (y los cambios sin subir): se mezclan al volver a entrar
function expireSession() {
  write(KEY_SESSION, null)
  write(KEY_EXPIRED, true)
  useAuth.setState({ token: null, user: null, syncError: EXPIRED_MESSAGE, sessionExpired: true })
}

async function startSession({ token, user }) {
  // Los datos de ejemplo nunca se suben a la cuenta: se borran antes de que
  // exista un token con el que sincronizar
  if (await purgeLocal(isDemoId)) await useStore.getState().refresh()
  write(KEY_SESSION, { token, user })
  write(KEY_EXPIRED, null)
  // Cuenta nueva en este dispositivo: subir todo lo local y bajar todo lo remoto
  write(KEY_SYNC, EMPTY_SYNC)
  useAuth.setState({ token, user, syncError: null, lastSyncAt: null, sessionExpired: false })
  syncNow()
}

// ─── Motor de sincronización ────────────────────────────────
let running = null
let again = false

async function syncNow() {
  if (!useAuth.getState().token) return
  if (running) { again = true; return running }

  running = (async () => {
    useAuth.setState({ syncing: true })
    try {
      do {
        again = false
        await syncOnce()
      } while (again)
      if (useAuth.getState().token) useAuth.setState({ syncError: null })
    } catch (e) {
      if (e.status === 401) {
        expireSession()
      } else {
        useAuth.setState({ syncError: e.message })
      }
    } finally {
      useAuth.setState({ syncing: false })
      running = null
    }
  })()
  return running
}

async function syncOnce() {
  const { token } = useAuth.getState()
  const state = read(KEY_SYNC, EMPTY_SYNC)
  // -1 ms: un cambio hecho en el mismo milisegundo que el envío se reenvía la próxima vez
  const startedAt = Date.now() - 1

  const changes = await changesSince(state.pushedAt)
  const res = await api('/sync', { token, body: { since: state.cursor, changes } })
  const applied = await applyRemote(res.changes)

  const lastSyncAt = Date.now()
  write(KEY_SYNC, { cursor: res.cursor, pushedAt: startedAt, lastSyncAt })
  useAuth.setState({ lastSyncAt })
  if (applied > 0) await useStore.getState().refresh()
}

// ─── Disparadores automáticos ───────────────────────────────
let debounce = null
let started = false
export function startAutoSync() {
  if (started) return
  started = true
  onLocalChange(() => {
    clearTimeout(debounce)
    debounce = setTimeout(syncNow, 1500)
  })
  window.addEventListener('online', syncNow)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow()
  })
  useAuth.getState().refreshUser()
  syncNow()
}
