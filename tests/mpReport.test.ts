import { describe, expect, it } from 'vitest'
import { parseSettlementReport, planYieldImport, checkMoves } from '@/mpReport'
import type { Transaction, Wallet } from '@shared/types'

// Mismo formato que el reporte real de Mercado Pago (datos inventados)
const HEAD = 'SOURCE_ID;PAYMENT_METHOD_TYPE;TRANSACTION_TYPE;TRANSACTION_AMOUNT;TRANSACTION_DATE;FEE_AMOUNT;SETTLEMENT_DATE;REAL_AMOUNT;TAXES_AMOUNT;BUSINESS_UNIT;SUB_UNIT;MONEY_RELEASE_DATE'
const row = (id: string, pm: string, amount: number, date: string, settle = date, unit = '') =>
  `${id};${pm};SETTLEMENT;${amount};${date};0.00;${settle};${amount};0.00;;${unit};`
const CSV = [
  HEAD,
  // Rendimientos: dos filas (cuenta y reserva) pagadas pasada la medianoche
  row('y3', '', 0.5, '2026-11-12T00:10:00.000-04:00'), // por el 11
  row('y3', '', 30, '2026-11-12T00:10:00.000-04:00'),
  row('y2', '', 3, '2026-11-09T23:50:00.000-04:00'), // por el 9 y 10? no: 23:50 -04 = 00:50 del 10 → día 9
  row('y2', '', 90, '2026-11-09T23:50:00.000-04:00'),
  row('y1', '', 1, '2026-11-01T23:50:00.000-04:00'), // antes de que exista la billetera
  row('y1', '', 1, '2026-11-01T23:50:00.000-04:00'),
  // Movimientos
  row('m1', 'available_money', -5000, '2026-11-03T10:00:00.000-04:00', undefined, 'QR'), // coincide
  row('m2', 'available_money', -6438, '2026-11-04T22:28:00.000-04:00'), // en Flujo, un día después
  row('m3', 'available_money', -6121.35, '2026-11-05T08:41:00.000-04:00'), // centavos distintos
  row('m4', 'available_money', -2000, '2026-11-06T09:00:00.000-04:00'), // falta en Flujo
  row('m5', 'available_money', -100, '2026-11-06T09:00:00.000-04:00'), // dos filas = un gasto de Flujo
  row('m5', 'available_money', -50, '2026-11-06T09:01:00.000-04:00'),
  row('m6', 'available_money', -900, '2026-11-07T09:00:00.000-04:00', undefined, 'QR'), // cobro y devolución
  row('m7', 'available_money', 900, '2026-11-07T09:05:00.000-04:00'),
  row('m8', 'bank_transfer', 1000, '2026-10-30T09:00:00.000-04:00'), // antes de la billetera
].join('\n')

const account: Wallet = { id: 'cuenta', name: 'Mercado Pago', type: 'virtual', initialBalance: 0, createdAt: '2026-11-02', tnaEnabled: true, tna: 19 }
const reserve: Wallet = { id: 'reserva', name: 'Ahorros', type: 'savings', initialBalance: 0, createdAt: '2026-11-02', tnaEnabled: true, tna: 19 }
const y = (walletId: string, date: string, amount: number): Transaction =>
  ({ id: `yield-${walletId}-${date}`, type: 'income', amount, walletId, category: 'yield', date, isYield: true })
const tx = (id: string, date: string, amount: number, walletId = 'cuenta', extra: Partial<Transaction> = {}): Transaction =>
  ({ id, type: amount > 0 ? 'income' : 'expense', amount: Math.abs(amount), walletId, category: 'other', date, desc: id, ...extra })

describe('reporte de Mercado Pago', () => {
  it('separa rendimientos (dos filas por pago, del día anterior) y movimientos en hora argentina', () => {
    const report = parseSettlementReport(CSV)!
    expect(report.yields.map(p => [p.day, p.amounts])).toEqual([
      ['2026-11-01', [1, 1]],
      ['2026-11-09', [3, 90]],
      ['2026-11-11', [0.5, 30]],
    ])
    expect(report.moves.find(m => m.id === 'm2')?.day).toBe('2026-11-04')
    expect(report.moves).toHaveLength(9)
  })

  it('un rendimiento que llega a la mañana (6:46 en Argentina) es del día anterior', () => {
    const report = parseSettlementReport([HEAD, row('y', '', 109.9, '2026-12-04T05:46:37.000-04:00')].join('\n'))!
    expect(report.yields.map(p => p.day)).toEqual(['2026-12-03'])
  })

  it('rechaza un archivo que no es el reporte', () => {
    expect(parseSettlementReport('fecha,monto\n2026-11-01,100')).toBeNull()
    expect(parseSettlementReport('')).toBeNull()
  })

  it('usa lo que pagó MP: cada fila a su billetera y repartida en los días que cubre', () => {
    const report = parseSettlementReport(CSV)!
    const txs = [
      y('cuenta', '2026-11-08', 1), y('cuenta', '2026-11-09', 1), y('cuenta', '2026-11-10', 0.4), y('cuenta', '2026-11-11', 0.4),
      y('reserva', '2026-11-08', 40), y('reserva', '2026-11-09', 40), y('reserva', '2026-11-10', 30), y('reserva', '2026-11-11', 30),
    ]
    // Del 2 al 9 hubo un solo pago: cubre del 2 (alta de la billetera) al 9
    const plan = planYieldImport(report, account, reserve, txs, '2026-11-30')
    expect(plan.payments).toBe(2)
    expect(plan.totals).toEqual([
      { walletId: 'cuenta', flujo: 2.8, mp: 3.5 },
      { walletId: 'reserva', flujo: 140, mp: 120 },
    ])
    const on = (w: string, d: string) => plan.writes.find(t => t.walletId === w && t.date === d)
    // El pago del 9 (3 y 90) se reparte en proporción a lo calculado del 8 y el 9
    expect(on('cuenta', '2026-11-08')?.amount).toBe(1.5)
    expect(on('cuenta', '2026-11-09')?.amount).toBe(1.5)
    expect(on('reserva', '2026-11-08')?.amount).toBe(45)
    expect(on('reserva', '2026-11-09')?.amount).toBe(45)
    // El 10 y el 11 los cubre el pago siguiente
    expect(on('reserva', '2026-11-10')!.amount + on('reserva', '2026-11-11')!.amount).toBe(30)
    expect(plan.writes.every(t => t.yieldManual && t.isYield)).toBe(true)
    // Volver a importar no cambia nada
    const again = planYieldImport(report, account, reserve, [...txs.filter(t => !plan.writes.some(w => w.id === t.id)), ...plan.writes], '2026-11-30')
    expect(again.writes).toEqual([])
  })

  it('si la reserva todavía no existía, la cuenta se queda con su fila y la otra se informa', () => {
    const report = parseSettlementReport(CSV)!
    const later: Wallet = { ...reserve, createdAt: '2026-11-20' }
    // Lo calculado para la cuenta (2) se parece a la fila de 3, no a la de 90
    const txs = [y('cuenta', '2026-11-08', 1), y('cuenta', '2026-11-09', 1), y('cuenta', '2026-11-10', 0.4), y('cuenta', '2026-11-11', 0.4)]
    const plan = planYieldImport(report, account, later, txs, '2026-11-30')
    expect(plan.totals).toEqual([{ walletId: 'cuenta', flujo: 2.8, mp: 3.5 }])
    expect(plan.unassigned).toEqual([{ day: '2026-11-09', amount: 90 }, { day: '2026-11-11', amount: 30 }])
    expect(plan.writes.every(t => t.walletId === 'cuenta')).toBe(true)
  })

  it('sin reserva, los dos rendimientos van a la cuenta', () => {
    const report = parseSettlementReport(CSV)!
    const plan = planYieldImport(report, account, null, [y('cuenta', '2026-11-09', 1)], '2026-11-30')
    expect(plan.totals).toEqual([{ walletId: 'cuenta', flujo: 1, mp: 123.5 }])
  })

  it('marca fechas y centavos distintos, lo que falta y lo que no figura en el reporte', () => {
    const report = parseSettlementReport(CSV)!
    const txs = [
      tx('Café', '2026-11-03', -5000),
      tx('Pizzas', '2026-11-05', -6438),
      tx('Spotify', '2026-11-05', -6121.25),
      tx('Kiosco', '2026-11-06', -150),
      tx('Regalo', '2026-11-08', -700),
      // Pase de la cuenta a la reserva: el reporte nunca lo trae
      tx('pase-out', '2026-11-02', -1000, 'cuenta', { isTransfer: true, transferPairId: 'pase-in' }),
      tx('pase-in', '2026-11-02', 1000, 'reserva', { isTransfer: true, transferPairId: 'pase-out' }),
    ]
    const check = checkMoves(report, [account, reserve], txs, '2026-11-30')
    expect(check.dateDiff.map(d => [d.tx.desc, d.move.day])).toEqual([['Pizzas', '2026-11-04']])
    expect(check.amountDiff.map(d => [d.tx.desc, d.move.amount])).toEqual([['Spotify', -6121.35]])
    expect(check.missing.map(m => m.amount)).toEqual([-2000])
    expect(check.extra.map(t => t.desc)).toEqual(['Regalo'])
    expect(check.matched).toBe(2) // el café y el kiosco (dos filas = un gasto)
  })
})
