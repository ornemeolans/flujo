import { describe, expect, it } from 'vitest'
import { computeSplit, groupMessage, personMessage, whatsappLink, money } from '@/split'
import type { Split } from '@shared/types'

const people = [{ id: 'ana', name: 'Ana' }, { id: 'bruno', name: 'Bruno' }, { id: 'caro', name: 'Caro' }, { id: 'dani', name: 'Dani' }]
const all = people.map(p => p.id)

describe('dividir gastos', () => {
  it('reparte en partes iguales y calcula quién le paga a quién', () => {
    // Asado: Ana pagó la carne, Bruno las bebidas; todo entre los cuatro
    const split = { people, expenses: [
      { id: '1', desc: 'Carne', amount: 40_000, paidBy: 'ana', among: all },
      { id: '2', desc: 'Bebidas', amount: 20_000, paidBy: 'bruno', among: all },
    ] }
    const r = computeSplit(split)
    expect(r.total).toBe(60_000)
    expect(r.people.map(p => [p.name, p.paid, p.share, p.balance])).toEqual([
      ['Ana', 40_000, 15_000, 25_000],
      ['Bruno', 20_000, 15_000, 5_000],
      ['Caro', 0, 15_000, -15_000],
      ['Dani', 0, 15_000, -15_000],
    ])
    // Lo que se transfiere salda exactamente las deudas
    const net = new Map(all.map(id => [id, 0]))
    for (const t of r.transfers) { net.set(t.from, net.get(t.from)! - t.amount); net.set(t.to, net.get(t.to)! + t.amount) }
    // Quien tiene saldo a favor recibe exactamente eso; quien debe, paga exactamente eso
    for (const p of r.people) expect(net.get(p.id)).toBeCloseTo(p.balance, 2)
    expect(r.transfers.length).toBeLessThanOrEqual(people.length - 1)
  })

  it('cada gasto se divide solo entre quienes participaron', () => {
    const r = computeSplit({ people, expenses: [
      { id: '1', desc: 'Vino', amount: 9_000, paidBy: 'caro', among: ['ana', 'caro', 'dani'] },
    ] })
    expect(r.people.find(p => p.id === 'bruno')).toMatchObject({ share: 0, balance: 0 })
    expect(r.transfers).toEqual([
      { from: 'ana', to: 'caro', amount: 3_000 },
      { from: 'dani', to: 'caro', amount: 3_000 },
    ])
  })

  it('los centavos sobrantes no se pierden: $100 entre 3 suma $100', () => {
    const r = computeSplit({ people: people.slice(0, 3), expenses: [{ id: '1', desc: 'x', amount: 100, paidBy: 'ana', among: ['ana', 'bruno', 'caro'] }] })
    const shares = r.people.map(p => p.share)
    expect(shares).toEqual([33.34, 33.33, 33.33])
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10)
  })

  it('ignora gastos sin pagador válido o sin participantes', () => {
    const r = computeSplit({ people, expenses: [
      { id: '1', desc: 'x', amount: 500, paidBy: 'nadie', among: all },
      { id: '2', desc: 'y', amount: 500, paidBy: 'ana', among: [] },
      { id: '3', desc: 'z', amount: 0, paidBy: 'ana', among: all },
    ] })
    expect(r.total).toBe(0)
    expect(r.transfers).toEqual([])
  })

  it('arma los mensajes para WhatsApp', () => {
    const split: Pick<Split, 'name' | 'people' | 'expenses'> = { name: 'Asado del sábado', people: people.slice(0, 2), expenses: [
      { id: '1', desc: 'Carne', amount: 30_000, paidBy: 'ana', among: ['ana', 'bruno'] },
    ] }
    const group = groupMessage(split)
    expect(group).toContain('🧾 *Asado del sábado*')
    expect(group).toContain('• Bruno le paga $15.000 a Ana')
    expect(personMessage(split, 'bruno')).toContain('Tenés que pagarle $15.000 a Ana.')
    expect(personMessage(split, 'ana')).toContain('Bruno te tiene que pagar $15.000.')
    expect(whatsappLink('a b&c')).toBe('https://wa.me/?text=a%20b%26c')
    expect(money(1500)).toBe('$1.500')
    expect(money(1500.5)).toBe('$1.500,50')
  })

  it('si nadie le debe a nadie, lo dice', () => {
    const split = { name: 'x', people: people.slice(0, 2), expenses: [
      { id: '1', desc: 'a', amount: 100, paidBy: 'ana', among: ['ana', 'bruno'] },
      { id: '2', desc: 'b', amount: 100, paidBy: 'bruno', among: ['ana', 'bruno'] },
    ] }
    expect(groupMessage(split)).toContain('Están todos a mano.')
    expect(personMessage(split, 'ana')).toContain('Estás a mano')
  })
})
