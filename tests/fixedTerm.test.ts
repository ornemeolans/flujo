import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { planFixedTerms, fixedTermStatus, fixedTermMaturity, fixedTermInterestId } from '@/fixedTerm'
import { useStore, selectors } from '@/store'
import { wipeLocal } from '@/db'
import { localISO, addDays } from '@shared/dates'
import type { Transaction, Wallet } from '@shared/types'

const pf = (extra: Partial<NonNullable<Wallet['fixedTerm']>> = {}): Wallet => ({
  id: 'pf', name: 'Plazo fijo Nación', type: 'savings', initialBalance: 1_000_000, createdAt: '2026-11-01',
  fixedTerm: { start: '2026-11-01', days: 30, tna: 19.25, entity: 'BANCO DE LA NACION ARGENTINA', ...extra },
})
const interestOf = (days: number, tna: number, capital: number) => Math.round(capital * (tna / 100) * (days / 365) * 100) / 100

describe('plazo fijo', () => {
  it('no rinde día a día: acredita todo el interés el día que vence', () => {
    expect(fixedTermMaturity(pf().fixedTerm!)).toBe('2026-12-01')
    expect(planFixedTerms([pf()], [], '2026-11-30')).toEqual({ interests: [], renewed: [] })
    const { interests, renewed } = planFixedTerms([pf()], [], '2026-12-01')
    expect(interests).toHaveLength(1)
    expect(interests[0]).toMatchObject({
      id: fixedTermInterestId('pf', '2026-11-01'), type: 'income', date: '2026-12-01', category: 'yield',
      amount: interestOf(30, 19.25, 1_000_000), desc: 'Interés plazo fijo 30 días (TNA 19.25%)',
    })
    expect(renewed).toEqual([]) // sin renovación automática, la plata queda ahí
  })

  it('no duplica el interés ya registrado (otro dispositivo o una corrección a mano)', () => {
    const done: Transaction = { id: fixedTermInterestId('pf', '2026-11-01'), type: 'income', amount: 1, walletId: 'pf', category: 'yield', date: '2026-12-01' }
    expect(planFixedTerms([pf()], [done], '2026-12-15').interests).toEqual([])
  })

  it('el capital es el saldo del día de inicio, con lo que se depositó ese día', () => {
    const deposit: Transaction = { id: 'd', type: 'income', amount: 500_000, walletId: 'pf', category: 'other', date: '2026-11-01' }
    const later: Transaction = { id: 'l', type: 'income', amount: 999, walletId: 'pf', category: 'other', date: '2026-11-10' }
    const { interests } = planFixedTerms([pf()], [deposit, later], '2026-12-01')
    expect(interests[0].amount).toBe(interestOf(30, 19.25, 1_500_000))
  })

  it('con renovación automática, capital más interés arrancan otro plazo con la tasa del día', () => {
    const { interests, renewed } = planFixedTerms([pf({ autoRenew: true })], [], '2027-01-05', () => 18)
    const first = interestOf(30, 19.25, 1_000_000)
    expect(interests.map(t => [t.date, t.amount])).toEqual([
      ['2026-12-01', first],
      ['2026-12-31', interestOf(30, 18, 1_000_000 + first)],
    ])
    expect(renewed[0].fixedTerm).toMatchObject({ start: '2026-12-31', tna: 18, autoRenew: true })
  })

  it('el estado para mostrar: vencimiento, interés a cobrar y días que faltan', () => {
    expect(fixedTermStatus(pf(), [], '2026-11-21')).toEqual({
      maturity: '2026-12-01', interest: interestOf(30, 19.25, 1_000_000), matured: false, daysLeft: 10,
    })
    expect(fixedTermStatus(pf(), [], '2026-12-02').matured).toBe(true)
  })
})

describe('plazo fijo en la app', () => {
  beforeEach(async () => {
    await wipeLocal()
    await useStore.getState().refresh()
  })

  it('al guardar uno ya vencido se acredita el interés y no genera rendimientos diarios', async () => {
    const start = addDays(localISO(), -31)
    await useStore.getState().saveWallet({ ...pf({ start }), tnaEnabled: false })
    const { transactions, wallets } = useStore.getState()
    const mine = transactions.filter(t => t.walletId === 'pf')
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ fixedTermStart: start, amount: interestOf(30, 19.25, 1_000_000) })
    expect(selectors.walletBalance(wallets.find(w => w.id === 'pf')!, transactions)).toBe(1_000_000 + interestOf(30, 19.25, 1_000_000))
  })
})
