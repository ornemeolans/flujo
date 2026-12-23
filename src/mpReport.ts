// Conciliación con el reporte de liquidaciones de Mercado Pago (settlement report, CSV).
//
// Lo que se aprendió comparando un reporte real con Flujo:
// - Los rendimientos vienen sin PAYMENT_METHOD_TYPE, de a dos filas con el mismo
//   SOURCE_ID: una es lo que rindió la cuenta y la otra lo que rindió la reserva.
// - Se pagan pasada la medianoche (hora argentina) por el día anterior, y a veces un
//   solo pago cubre varios días (fines de semana, feriados).
// - El reporte no trae las transferencias enviadas ni los pases entre la cuenta y la
//   reserva, y un pago puede venir partido en varias filas (o al revés en Flujo).
import { addDays } from '@shared/dates'
import type { ISODate, Transaction, Wallet } from '@shared/types'

export interface ReportYield { id: string; day: ISODate; amounts: number[] }
export interface ReportMove { id: string; day: ISODate; settleDay: ISODate; amount: number; unit: string }
export interface Report { yields: ReportYield[]; moves: ReportMove[] }

const round2 = (n: number) => Math.round(n * 100) / 100
const HOUR = 3_600_000

/** Día en Argentina (UTC-3, sin horario de verano) de un timestamp con zona */
const argDay = (ts: string, shiftHours = 0) => new Date(Date.parse(ts) - (3 + shiftHours) * HOUR).toISOString().slice(0, 10)

/** Lee el CSV; null si no parece un reporte de liquidaciones de Mercado Pago */
export function parseSettlementReport(text: string): Report | null {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return null
  const sep = lines[0].includes(';') ? ';' : ','
  const head = lines[0].split(sep).map(h => h.trim().replace(/^"|"$/g, ''))
  const col = (name: string) => head.indexOf(name)
  const need = ['SOURCE_ID', 'PAYMENT_METHOD_TYPE', 'TRANSACTION_AMOUNT', 'TRANSACTION_DATE', 'SETTLEMENT_DATE', 'REAL_AMOUNT']
  if (need.some(n => col(n) < 0)) return null

  const yields = new Map<string, ReportYield>()
  const moves: ReportMove[] = []
  for (const line of lines.slice(1)) {
    const c = line.split(sep).map(v => v.trim().replace(/^"|"$/g, ''))
    const amount = Number(c[col('REAL_AMOUNT')] || c[col('TRANSACTION_AMOUNT')])
    const date = c[col('TRANSACTION_DATE')]
    if (!Number.isFinite(amount) || !date || Number.isNaN(Date.parse(date))) continue
    const id = c[col('SOURCE_ID')]
    if (!c[col('PAYMENT_METHOD_TYPE')]) {
      // Rendimiento: lo que se paga a la madrugada o a la mañana es del día anterior
      // (a veces llega pasadas las 6, como un pago de las 6:46)
      const day = argDay(date, 12)
      const entry = yields.get(id) ?? { id, day, amounts: [] }
      entry.amounts.push(amount)
      yields.set(id, entry)
    } else {
      const unit = col('SUB_UNIT') >= 0 ? c[col('SUB_UNIT')] : ''
      moves.push({ id, day: argDay(date), settleDay: argDay(c[col('SETTLEMENT_DATE')] || date), amount, unit })
    }
  }
  return { yields: [...yields.values()].sort((a, b) => a.day.localeCompare(b.day)), moves }
}

// ─── Rendimientos ────────────────────────────────────────────
export interface YieldPlan {
  writes: Transaction[]
  /** Totales del período importado, por billetera: lo que tenía Flujo y lo que pagó MP */
  totals: { walletId: string; flujo: number; mp: number }[]
  payments: number
  /** Rendimientos que MP pagó a una reserva que Flujo no tenía esos días (no se cargan) */
  unassigned: { day: ISODate; amount: number }[]
}

const yieldId = (walletId: string, day: ISODate) => `yield-${walletId}-${day}`

/**
 * Reemplaza los rendimientos calculados por los que pagó Mercado Pago.
 * Cada pago se reparte entre los días que cubre en proporción a lo que había calculado
 * Flujo (así un pago de viernes a domingo queda en los tres días) y queda fijo (yieldManual).
 * Con dos billeteras, cada fila va a la que tenía el monto más parecido. Si una de las dos
 * todavía no existía en Flujo esos días, la otra se queda con la fila más parecida a lo que
 * calculó y la sobrante se informa en `unassigned` (antes se descartaba sin avisar y, al
 * compararse contra cero, la cuenta podía quedarse con la fila de la reserva).
 */
export function planYieldImport(report: Report, account: Wallet, reserve: Wallet | null, transactions: Transaction[], todayStr: ISODate): YieldPlan {
  const yieldsOf = (w: Wallet) => new Map(transactions.filter(t => t.walletId === w.id && t.isYield).map(t => [t.date, t]))
  const own = new Map([[account.id, yieldsOf(account)], ...(reserve ? [[reserve.id, yieldsOf(reserve)] as const] : [])])
  const startOf = (w: Wallet) => [...own.get(w.id)!.keys()].sort()[0] ?? w.createdAt ?? '0000-00-00'

  const writes: Transaction[] = []
  const totals = new Map<string, { flujo: number; mp: number }>()
  const unassigned: YieldPlan['unassigned'] = []
  let payments = 0
  let prev: ISODate | null = null

  // Un reporte posterior sigue desde el último rendimiento ya importado (si es reciente):
  // el primer pago puede cubrir un fin de semana que empezó antes del reporte
  const first = report.yields[0]?.day
  const imported = first && [...own.values()].flatMap(m => [...m.values()])
    .filter(t => t.yieldManual && t.date < first && addDays(t.date, 7) >= first)
    .map(t => t.date).sort().at(-1)
  if (imported) prev = imported

  for (const p of report.yields) {
    const from: ISODate = prev ? addDays(prev, 1) : p.day
    prev = p.day
    if (p.day >= todayStr) continue
    const period = (w: Wallet) => {
      const out: ISODate[] = []
      for (let d = from; d <= p.day; d = addDays(d, 1)) if (d >= startOf(w)) out.push(d)
      return out
    }
    const calc = (w: Wallet, days: ISODate[]) => days.reduce((s, d) => s + (own.get(w.id)!.get(d)?.amount ?? 0), 0)

    // Qué monto va a cada billetera
    const parts: [Wallet, number][] = []
    if (reserve && p.amounts.length === 2) {
      const [a, b] = p.amounts
      const da = period(account), dr = period(reserve)
      if (da.length && dr.length) {
        const fa = calc(account, da), fr = calc(reserve, dr)
        const straight = Math.abs(a - fa) + Math.abs(b - fr) <= Math.abs(b - fa) + Math.abs(a - fr)
        parts.push([account, straight ? a : b], [reserve, straight ? b : a])
      } else if (da.length || dr.length) {
        // Una de las dos no existía en Flujo esos días: la que sí existe se queda con la fila
        // más parecida a lo que calculó, y la otra se informa en lugar de perderse en silencio
        const [w, days] = da.length ? [account, da] : [reserve, dr]
        const f = calc(w, days)
        const mine = Math.abs(a - f) <= Math.abs(b - f) ? a : b
        parts.push([w, mine])
        unassigned.push({ day: p.day, amount: mine === a ? b : a })
      }
    } else {
      parts.push([account, round2(p.amounts.reduce((s, x) => s + x, 0))])
    }

    let used = false
    for (const [w, lump] of parts) {
      const days = period(w)
      if (!days.length) continue
      used = true
      const flujo = calc(w, days)
      const t = totals.get(w.id) ?? { flujo: 0, mp: 0 }
      totals.set(w.id, { flujo: round2(t.flujo + flujo), mp: round2(t.mp + lump) })
      // Reparto proporcional; el último día se lleva el resto de centavos
      const weights = flujo > 0 ? days.map(d => own.get(w.id)!.get(d)?.amount ?? 0) : days.map((_, i) => (i === days.length - 1 ? 1 : 0))
      const totalWeight = weights.reduce((s, x) => s + x, 0)
      let rest = lump
      days.forEach((day, i) => {
        const amount = i === days.length - 1 ? round2(rest) : round2(lump * weights[i] / totalWeight)
        rest -= amount
        const current = own.get(w.id)!.get(day)
        if (!current && amount === 0) return
        if (current?.yieldManual && current.amount === amount) return
        writes.push({
          ...current,
          id: current?.id ?? yieldId(w.id, day),
          type: 'income', amount, walletId: w.id, category: 'yield', date: day,
          desc: 'Rendimiento diario (pagado por Mercado Pago)',
          cuotas: 1, cuotaActual: 1, createdAt: current?.createdAt ?? day,
          isYield: true, yieldManual: true,
        })
      })
    }
    if (used) payments++
  }
  return { writes, payments, unassigned, totals: [...totals].map(([walletId, t]) => ({ walletId, ...t })) }
}

// ─── Movimientos ─────────────────────────────────────────────
export interface MoveCheck {
  /** Mismo monto, otra fecha */
  dateDiff: { move: ReportMove; tx: Transaction }[]
  /** Misma fecha, diferencia de centavos */
  amountDiff: { move: ReportMove; tx: Transaction }[]
  /** En Mercado Pago y no en Flujo */
  missing: ReportMove[]
  /** En Flujo y no en el reporte (transferencias enviadas, pases a la reserva…) */
  extra: Transaction[]
  matched: number
}

const signed = (t: Transaction) => (t.type === 'income' ? t.amount : -t.amount)
const dayDiff = (a: ISODate, b: ISODate) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
const near = (a: number, b: number, tol = 0.005) => Math.abs(a - b) <= tol

/** Algún subconjunto (hasta `max` elementos) que sume `target`; devuelve sus índices */
function subsetSum(values: number[], target: number, max = 8): number[] | null {
  const n = Math.min(values.length, 22)
  const pick: number[] = []
  const walk = (start: number, sum: number): boolean => {
    if (pick.length >= 2 && near(sum, target, 0.01)) return true
    if (pick.length === max) return false
    for (let i = start; i < n; i++) {
      pick.push(i)
      if (walk(i + 1, sum + values[i])) return true
      pick.pop()
    }
    return false
  }
  return walk(0, 0) ? [...pick] : null
}

/** Cruza los movimientos del reporte con los de Flujo de esas billeteras, desde que existen en Flujo */
export function checkMoves(report: Report, wallets: Wallet[], transactions: Transaction[], todayStr: ISODate): MoveCheck {
  const ids = new Set(wallets.map(w => w.id))
  const start = wallets.map(w => w.createdAt ?? '0000-00-00').sort()[0]
  // Los pases entre estas billeteras (cuenta ↔ reserva) no figuran en el reporte
  const byId = new Map(transactions.map(t => [t.id, t]))
  const internal = (t: Transaction) => t.isTransfer && !!t.transferPairId && ids.has(byId.get(t.transferPairId)?.walletId ?? '')
  const txs = transactions.filter(t => ids.has(t.walletId) && !t.isYield && !internal(t) && t.date >= start && t.date < todayStr)
  let moves = report.moves.filter(m => m.day >= start && m.day < todayStr)

  // Un cobro y su devolución del mismo día se cancelan
  moves = moves.filter(m => !moves.some(o => o !== m && o.day === m.day && near(o.amount, -m.amount)))

  const freeTx = new Set(txs)
  const freeMove = new Set(moves)
  const take = (m: ReportMove, t: Transaction) => { freeMove.delete(m); freeTx.delete(t) }
  const result: MoveCheck = { dateDiff: [], amountDiff: [], missing: [], extra: [], matched: 0 }

  // 1. Mismo monto el día de la operación o el de la acreditación
  for (const m of moves) {
    const t = [...freeTx].find(t => near(signed(t), m.amount) && (t.date === m.day || t.date === m.settleDay))
    if (t) { take(m, t); result.matched++ }
  }
  // 2. Mismo monto con unos días de diferencia
  for (const m of [...freeMove]) {
    const t = [...freeTx].filter(t => near(signed(t), m.amount) && dayDiff(t.date, m.day) <= 4)
      .sort((a, b) => dayDiff(a.date, m.day) - dayDiff(b.date, m.day))[0]
    if (t) { take(m, t); result.dateDiff.push({ move: m, tx: t }) }
  }
  // 3. Diferencia de centavos el mismo día
  for (const m of [...freeMove]) {
    const t = [...freeTx].find(t => Math.abs(signed(t) - m.amount) < 1 && Math.sign(signed(t)) === Math.sign(m.amount) && dayDiff(t.date, m.day) <= 1)
    if (t) { take(m, t); result.amountDiff.push({ move: m, tx: t }) }
  }
  // 4. Un movimiento de un lado es la suma de varios del otro (el mismo día o el siguiente)
  for (const m of [...freeMove]) {
    const pool = [...freeTx].filter(t => Math.sign(signed(t)) === Math.sign(m.amount) && dayDiff(t.date, m.day) <= 1)
    const hit = subsetSum(pool.map(signed), m.amount)
    if (hit) { freeMove.delete(m); hit.forEach(i => freeTx.delete(pool[i])); result.matched++ }
  }
  for (const t of [...freeTx]) {
    const pool = [...freeMove].filter(m => Math.sign(m.amount) === Math.sign(signed(t)) && (dayDiff(t.date, m.day) <= 1 || dayDiff(t.date, m.settleDay) <= 1))
    const hit = subsetSum(pool.map(m => m.amount), signed(t))
    if (hit) { freeTx.delete(t); hit.forEach(i => freeMove.delete(pool[i])); result.matched++ }
  }

  result.missing = [...freeMove].sort((a, b) => a.day.localeCompare(b.day))
  result.extra = [...freeTx].sort((a, b) => a.date.localeCompare(b.date))
  return result
}
