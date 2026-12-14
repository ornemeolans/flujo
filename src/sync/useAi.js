import { useEffect, useState } from 'react'
import { useAuth } from '@/store/auth'
import { api, ApiError } from './api'

let enabled = null // se consulta una vez; un fallo no se recuerda
const RETRY_MS = [5_000, 15_000, 45_000]

/** La IA pasa por la API: hace falta sesión y que el servidor tenga clave de Gemini */
export function useAiAvailable() {
  const signedIn = useAuth(s => !!s.token)
  const [available, setAvailable] = useState(enabled)

  useEffect(() => {
    if (!signedIn || enabled !== null) return
    let active = true
    let timer
    // El servidor gratuito se duerme: la primera consulta puede fallar mientras arranca
    const ask = attempt => api('/config')
      .then(({ aiEnabled }) => {
        enabled = !!aiEnabled
        if (active) setAvailable(enabled)
      })
      .catch(() => {
        if (active && attempt < RETRY_MS.length) timer = setTimeout(() => ask(attempt + 1), RETRY_MS[attempt])
      })
    ask(0)
    return () => { active = false; clearTimeout(timer) }
  }, [signedIn])

  return signedIn && !!available
}

export async function aiRequest(path, body) {
  const { token } = useAuth.getState()
  try {
    return await api(path, { body, token })
  } catch (e) {
    throw new Error(e instanceof ApiError && e.status === 0 ? 'Necesitás conexión para usar esta función' : e.message)
  }
}
