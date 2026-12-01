import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { tnaBetween, withRateFrom, fetchMercadoFondoRate } from '@/rates'
import { useStore } from '@/store'
import { wipeLocal } from '@/db'
import { localISO } from '@shared/dates'
import type { Wallet } from '@shared/types'

// Valores reales publicados de Mercado Fondo - Clase A
const V18 = { fecha: '2026-11-18', vcp: 26484.999 }
const V19 = { fecha: '2026-11-19', vcp: 26498.57 }
const V26 = { fecha: '2026-11-26', vcp: 26592.516 }
const V27 = { fecha: '2026-11-27', vcp: 26605.944 }

const fund = (row: { fecha: string; vcp: number }) => [
  { fondo: 'Otro FCI', fecha: row.fecha, vcp: 1 },
  { fondo: 'Mercado Fondo - Clase A', ...row },
]
const fakeFetch = (last: object, prev: object, calls: string[] = []) =>
  (async (url: string) => {
    calls.push(url)
    return { ok: true, json: async () => fund((url.endsWith('/ultimo') ? last : prev) as never) }
  }) as unknown as typeof fetch

// Los tests corren en Node: un localStorage en memoria para la caché
const memory = new Map<string, string>()
globalThis.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
} as Storage

beforeEach(async () => {
  localStorage.clear()
  await wipeLocal()
  await useStore.getState().refresh()
})

describe('TNA de Mercado Fondo', () => {
  it('coincide con lo que pagó Mercado Pago (18,72% y 18,47%)', () => {
    expect(tnaBetween(V18, V19)).toEqual({ from: '2026-11-18', tna: 18.7 })
    expect(tnaBetween(V26, V27)).toEqual({ from: '2026-11-26', tna: 18.43 })
  })

  it('un fin de semana reparte la variación entre los días corridos', () => {
    // Viernes → lunes: 3 días
    const rate = tnaBetween({ fecha: '2026-11-27', vcp: 100 }, { fecha: '2026-11-30', vcp: 100 * (1 + 0.185 * 3 / 365) })
    expect(rate).toEqual({ from: '2026-11-27', tna: 18.5 })
  })

  it('descarta datos que no sirven', () => {
    expect(tnaBetween(V19, V18)).toBeNull()
    expect(tnaBetween(V18, { fecha: '2026-11-19', vcp: 0 })).toBeNull()
    expect(tnaBetween(V18, { fecha: '2026-11-19', vcp: V18.vcp * 1.5 })).toBeNull()
  })

  it('consulta la API una vez y usa la caché después', async () => {
    const calls: string[] = []
    expect(await fetchMercadoFondoRate(fakeFetch(V27, V26, calls))).toEqual({ from: '2026-11-26', tna: 18.43 })
    expect(await fetchMercadoFondoRate(fakeFetch(V19, V18, calls))).toEqual({ from: '2026-11-26', tna: 18.43 })
    expect(calls).toHaveLength(2)
  })

  it('sin conexión no devuelve tasa', async () => {
    const offline = (async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    expect(await fetchMercadoFondoRate(offline)).toBeNull()
  })
})

describe('aplicar la tasa a una billetera', () => {
  const mp: Wallet = { id: 'mp', name: 'MP', type: 'virtual', initialBalance: 0, tnaEnabled: true, tna: 18.8, tnaHistory: [{ tna: 18.9, from: '2026-11-02' }], tnaChangedAt: '2026-11-23', createdAt: '2026-11-02' }

  it('cierra la tasa anterior y abre la nueva desde el día del dato', () => {
    expect(withRateFrom(mp, { from: '2026-11-26', tna: 18.43 })).toMatchObject({
      tna: 18.43, tnaChangedAt: '2026-11-26',
      tnaHistory: [{ tna: 18.9, from: '2026-11-02' }, { tna: 18.8, from: '2026-11-23' }],
    })
  })

  it('el mismo día reemplaza la tasa; sin cambios o con un dato viejo no hace nada', () => {
    expect(withRateFrom(mp, { from: '2026-11-23', tna: 18.6 })).toMatchObject({ tna: 18.6, tnaChangedAt: '2026-11-23', tnaHistory: mp.tnaHistory })
    expect(withRateFrom(mp, { from: '2026-11-26', tna: 18.8 })).toBeNull()
    expect(withRateFrom(mp, { from: '2026-11-20', tna: 19 })).toBeNull()
  })

  it('en la app, actualiza solo las billeteras con TNA automática y recalcula sus rendimientos', async () => {
    const day = (n: number) => localISO(new Date(Date.now() - n * 86_400_000))
    const base = { type: 'virtual' as const, initialBalance: 100_000, tnaEnabled: true, tna: 10, tnaHistory: [], tnaChangedAt: day(5), createdAt: day(5) }
    await useStore.getState().saveWallet({ ...base, id: 'cuenta', name: 'Cuenta', tnaAuto: 'mercado-fondo' })
    await useStore.getState().saveWallet({ ...base, id: 'reserva', name: 'Reserva', tnaAuto: 'mercado-fondo' })
    await useStore.getState().saveWallet({ ...base, id: 'banco', name: 'Banco' })

    const prev = { fecha: day(3), vcp: 100 }
    const last = { fecha: day(2), vcp: 100 * (1 + 0.2 / 365) }
    expect(await useStore.getState().refreshAutoRates(fakeFetch(last, prev))).toBe(2)

    const { wallets, transactions } = useStore.getState()
    expect(wallets.find(w => w.id === 'cuenta')).toMatchObject({ tna: 20, tnaChangedAt: day(3) })
    expect(wallets.find(w => w.id === 'reserva')).toMatchObject({ tna: 20 })
    expect(wallets.find(w => w.id === 'banco')).toMatchObject({ tna: 10 })
    const yieldOf = (id: string, d: string) => transactions.find(t => t.walletId === id && t.isYield && t.date === d)?.desc
    expect(yieldOf('cuenta', day(4))).toBe('Rendimiento diario (TNA 10%)')
    expect(yieldOf('cuenta', day(3))).toBe('Rendimiento diario (TNA 20%)')
    expect(yieldOf('banco', day(3))).toBe('Rendimiento diario (TNA 10%)')
  })
})
