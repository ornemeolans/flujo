// Tasas automáticas desde la API pública de ArgentinaDatos.
// - Fondos de mercado de dinero (la cuenta remunerada de varias billeteras): la variación
//   entre los dos últimos valores de cuotaparte, llevada a 365 días, es la TNA que pagan.
//   Comprobado con Mercado Pago contra los rendimientos reales (18,70% vs 18,72% pagado).
// - Exchanges con rendimiento en pesos: publican el rendimiento anual efectivo (APY).
// - Plazo fijo: la TNA a 30 días que cada banco informa al BCRA.
import type { ISODate, Wallet } from '@shared/types'
import { normalize, cleanEntityName } from '@/bcra'

const API = 'https://api.argentinadatos.com/v1/finanzas'
const CACHE_MS = 3 * 60 * 60 * 1000 // se publica una vez por día hábil

export interface AutoRate {
  /** La tasa rige desde este día */
  from: ISODate
  tna: number
}

export interface RateSource {
  id: string
  label: string
  kind: 'fund' | 'exchange'
  /** Nombre exacto del fondo (fund) o entidad y moneda en ArgentinaDatos (exchange) */
  fund?: string
  entity?: string
  currency?: string
  /** Billeteras para las que se propone sola, por nombre o entidad */
  match: RegExp
}

// Solo la de Mercado Pago está comprobada contra pagos reales: las demás muestran
// el nombre del fondo para que se pueda verificar con lo que paga la billetera.
export const RATE_SOURCES: RateSource[] = [
  { id: 'mercado-fondo', label: 'Mercado Pago · Mercado Fondo', kind: 'fund', fund: 'Mercado Fondo - Clase A', match: /mercado ?pago/ },
  { id: 'uala', label: 'Ualá · Ualintec Ahorro Pesos', kind: 'fund', fund: 'Ualintec Ahorro Pesos - Clase A', match: /\buala\b|ualintec/ },
  { id: 'cocos', label: 'Cocos · Cocos Ahorro', kind: 'fund', fund: 'Cocos Ahorro - Clase A', match: /\bcocos\b/ },
  { id: 'balanz', label: 'Balanz · Capital Money Market', kind: 'fund', fund: 'Balanz Capital Money Market - Clase A', match: /\bbalanz\b/ },
  { id: 'delta-pesos', label: 'Delta Pesos', kind: 'fund', fund: 'Delta Pesos - Clase A', match: /\bdelta pesos\b/ },
  { id: 'fima-premium', label: 'Galicia · Fima Premium', kind: 'fund', fund: 'Fima Premium - Clase A', match: /\bfima\b/ },
  { id: 'fiwind', label: 'Fiwind (pesos)', kind: 'exchange', entity: 'fiwind', currency: 'ARS', match: /\bfiwind\b/ },
  { id: 'letsbit', label: 'Letsbit (pesos)', kind: 'exchange', entity: 'letsbit', currency: 'ARS', match: /\bletsbit\b/ },
  { id: 'ripio', label: 'Ripio (pesos)', kind: 'exchange', entity: 'ripio', currency: 'WARS', match: /\bripio\b/ },
]

export const rateSource = (id: string | undefined) => RATE_SOURCES.find(s => s.id === id)

/** La fuente que corresponde a una billetera por su entidad o su nombre, si hay una */
export function suggestSource(wallet: Pick<Wallet, 'name' | 'entityName'>): RateSource | undefined {
  const text = normalize(`${wallet.entityName ?? ''} ${wallet.name ?? ''}`)
  return RATE_SOURCES.find(s => s.match.test(text))
}

const days = (a: ISODate, b: ISODate) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 86_400_000)
const round2 = (n: number) => Math.round(n * 100) / 100
// Un valor fuera de rango es un dato mal publicado, no una tasa
const valid = (tna: number) => tna > 0 && tna < 200

/** TNA (con 2 decimales) entre dos valores de cuotaparte; null si los datos no sirven */
export function tnaBetween(prev: { fecha: ISODate; vcp: number }, last: { fecha: ISODate; vcp: number }): AutoRate | null {
  const n = days(prev.fecha, last.fecha)
  if (!(n > 0) || !(prev.vcp > 0) || !(last.vcp > 0)) return null
  const tna = round2((last.vcp / prev.vcp - 1) * (365 / n) * 100)
  return valid(tna) ? { from: prev.fecha, tna } : null
}

/** TNA equivalente a un rendimiento anual efectivo con capitalización diaria (en %) */
export const apyToTna = (apy: number) => round2((Math.pow(1 + apy / 100, 1 / 365) - 1) * 365 * 100)

// ─── Caché (localStorage puede no estar disponible) ──────────
function cached<T>(key: string): T | null {
  try {
    const item = JSON.parse(localStorage.getItem(key) ?? 'null')
    return item && Date.now() - item.at < CACHE_MS ? item.value : null
  } catch { return null }
}
function store(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), value })) } catch {}
}

async function getJson<T>(fetcher: typeof fetch, path: string): Promise<T> {
  const res = await fetcher(`${API}/${path}`, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(String(res.status))
  return res.json() as Promise<T>
}

interface FundRow { fondo: string; fecha: ISODate; vcp: number }
interface ExchangeRow { entidad: string; rendimientos: { moneda: string; apy: number; fecha: ISODate }[] }

async function fundRates(fetcher: typeof fetch): Promise<Record<string, AutoRate>> {
  const [last, prev] = await Promise.all([
    getJson<FundRow[]>(fetcher, 'fci/mercadoDinero/ultimo'),
    getJson<FundRow[]>(fetcher, 'fci/mercadoDinero/penultimo'),
  ])
  const out: Record<string, AutoRate> = {}
  for (const s of RATE_SOURCES.filter(s => s.kind === 'fund')) {
    const a = prev.find(f => f.fondo === s.fund), b = last.find(f => f.fondo === s.fund)
    const rate = a && b && tnaBetween(a, b)
    if (rate) out[s.id] = rate
  }
  return out
}

async function exchangeRates(fetcher: typeof fetch): Promise<Record<string, AutoRate>> {
  const rows = await getJson<ExchangeRow[]>(fetcher, 'rendimientos')
  const out: Record<string, AutoRate> = {}
  for (const s of RATE_SOURCES.filter(s => s.kind === 'exchange')) {
    const latest = rows.find(r => r.entidad === s.entity)?.rendimientos
      .filter(r => r.moneda === s.currency)
      .sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1)
    const tna = latest && apyToTna(latest.apy)
    if (latest && tna && valid(tna)) out[s.id] = { from: latest.fecha.slice(0, 10), tna }
  }
  return out
}

/** Tasas del día de las fuentes pedidas; las que no se pudieron obtener no aparecen */
export async function fetchRates(ids: string[], fetcher: typeof fetch = fetch): Promise<Record<string, AutoRate>> {
  const kinds = new Set(ids.map(id => rateSource(id)?.kind).filter(Boolean))
  const out: Record<string, AutoRate> = {}
  for (const [kind, load] of [['fund', fundRates], ['exchange', exchangeRates]] as const) {
    if (!kinds.has(kind)) continue
    const key = `flujo.rates.${kind}`
    let rates = cached<Record<string, AutoRate>>(key)
    if (!rates) {
      try {
        rates = await load(fetcher)
        store(key, rates)
      } catch {
        continue // sin conexión o API caída: se reintenta la próxima vez
      }
    }
    Object.assign(out, rates)
  }
  return out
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

// ─── Plazo fijo ──────────────────────────────────────────────
export interface FixedTermBank {
  /** Nombre legal, como lo publica el BCRA */
  entity: string
  name: string
  /** TNA a 30 días para clientes, en % */
  tna: number
}

interface PlazoFijoRow { entidad: string; tnaClientes: number | null }

/** Bancos con su TNA de plazo fijo a 30 días; [] si no hay conexión */
export async function fetchFixedTermBanks(fetcher: typeof fetch = fetch): Promise<FixedTermBank[]> {
  const key = 'flujo.rates.plazoFijo'
  const hit = cached<FixedTermBank[]>(key)
  if (hit) return hit
  try {
    const rows = await getJson<PlazoFijoRow[]>(fetcher, 'tasas/plazoFijo')
    const banks = rows
      .filter(r => r.tnaClientes && valid(r.tnaClientes * 100))
      .map(r => ({ entity: r.entidad, name: cleanEntityName(r.entidad), tna: round2(r.tnaClientes! * 100) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    store(key, banks)
    return banks
  } catch {
    return []
  }
}
