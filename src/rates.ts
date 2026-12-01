// TNA automática de Mercado Pago a partir de Mercado Fondo (el FCI de la cuenta remunerada).
// ArgentinaDatos publica el valor de cuotaparte de cada día hábil: la variación entre
// los dos últimos valores, llevada a 365 días, es la tasa que paga Mercado Pago
// (comprobado contra los rendimientos reales: 18,70% vs 18,72% pagado).
import type { ISODate, Wallet } from '@shared/types'

const API = 'https://api.argentinadatos.com/v1/finanzas/fci/mercadoDinero'
const FUND = 'Mercado Fondo - Clase A'
const CACHE_KEY = 'flujo.rates.mercadoFondo'
const CACHE_MS = 3 * 60 * 60 * 1000 // el valor se publica una vez por día hábil

export type RateSource = 'mercado-fondo'

export interface AutoRate {
  /** La tasa rige desde este día (el del penúltimo valor publicado) */
  from: ISODate
  tna: number
}

interface FundRow { fondo: string; fecha: ISODate; vcp: number }

const days = (a: ISODate, b: ISODate) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 86_400_000)

/** TNA (con 2 decimales) entre dos valores de cuotaparte; null si los datos no sirven */
export function tnaBetween(prev: { fecha: ISODate; vcp: number }, last: { fecha: ISODate; vcp: number }): AutoRate | null {
  const n = days(prev.fecha, last.fecha)
  if (!(n > 0) || !(prev.vcp > 0) || !(last.vcp > 0)) return null
  const tna = Math.round((last.vcp / prev.vcp - 1) * (365 / n) * 100 * 100) / 100
  // Un valor fuera de rango es un dato mal publicado, no una tasa
  if (!(tna > 0 && tna < 200)) return null
  return { from: prev.fecha, tna }
}

function readCache(): AutoRate | null {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
    return cached && Date.now() - cached.at < CACHE_MS ? cached.rate : null
  } catch { return null }
}

/** Última tasa de Mercado Fondo; null si no hay conexión o la API no responde */
export async function fetchMercadoFondoRate(fetcher: typeof fetch = fetch): Promise<AutoRate | null> {
  const cached = readCache()
  if (cached) return cached
  try {
    const get = async (which: 'ultimo' | 'penultimo') => {
      const res = await fetcher(`${API}/${which}`, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(String(res.status))
      const row = ((await res.json()) as FundRow[]).find(f => f.fondo === FUND)
      if (!row) throw new Error('sin Mercado Fondo')
      return row
    }
    const [last, prev] = await Promise.all([get('ultimo'), get('penultimo')])
    const rate = tnaBetween(prev, last)
    if (rate) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), rate })) } catch {}
    }
    return rate
  } catch {
    return null
  }
}

/**
 * La billetera con la tasa nueva desde `from`, o null si no cambia nada.
 * Una tasa más vieja que la vigente no se aplica: el historial no se reescribe.
 */
export function withRateFrom(wallet: Wallet, rate: AutoRate): Wallet | null {
  const since = wallet.tnaChangedAt ?? wallet.createdAt
  if (since && rate.from < since) return null
  if (wallet.tna === rate.tna) return null
  if (since && rate.from === since) return { ...wallet, tna: rate.tna }
  const history = [...(wallet.tnaHistory ?? [])]
  if (wallet.tna && wallet.tna > 0 && since) history.push({ tna: wallet.tna, from: since })
  return { ...wallet, tna: rate.tna, tnaHistory: history, tnaChangedAt: rate.from }
}
