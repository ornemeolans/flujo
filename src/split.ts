// Dividir gastos con amigos: cuánto puso cada uno, cuánto le corresponde y quién
// le paga a quién para quedar a mano. Todo se calcula en centavos enteros, así un
// reparto con resto (ej: $100 entre 3) suma exacto y nadie paga un centavo de más.
import type { Split } from '@shared/types'
import { fmt, fmt2 } from '@/utils'

export interface PersonBalance {
  id: string
  name: string
  /** Lo que pagó */
  paid: number
  /** Lo que le corresponde según lo que se dividió entre quienes participó */
  share: number
  /** paid - share: positivo le deben, negativo debe */
  balance: number
}

export interface SettleTransfer {
  from: string
  to: string
  amount: number
}

export interface SplitResult {
  total: number
  people: PersonBalance[]
  transfers: SettleTransfer[]
}

const toCents = (n: number) => Math.round((Number(n) || 0) * 100)
const toPesos = (c: number) => c / 100

export function computeSplit(split: Pick<Split, 'people' | 'expenses'>): SplitResult {
  const ids = split.people.map(p => p.id)
  const paid = new Map(ids.map(id => [id, 0]))
  const share = new Map(ids.map(id => [id, 0]))
  let total = 0

  for (const e of split.expenses) {
    const amount = toCents(e.amount)
    const among = e.among.filter(id => share.has(id))
    // Sin pagador válido o sin nadie entre quien dividir, el gasto no cuenta
    if (amount <= 0 || !paid.has(e.paidBy) || !among.length) continue
    total += amount
    paid.set(e.paidBy, paid.get(e.paidBy)! + amount)
    // Partes iguales; el resto de centavos va a los primeros de la lista
    const base = Math.floor(amount / among.length)
    const rest = amount - base * among.length
    among.forEach((id, i) => share.set(id, share.get(id)! + base + (i < rest ? 1 : 0)))
  }

  const people = split.people.map(p => {
    const balance = paid.get(p.id)! - share.get(p.id)!
    return { id: p.id, name: p.name, paid: paid.get(p.id)!, share: share.get(p.id)!, balance }
  })

  // Quién le paga a quién: el que más debe le paga al que más le deben, hasta saldar.
  // Así quedan pocas transferencias (como mucho una persona menos que el grupo).
  const debtors = people.filter(p => p.balance < 0).map(p => ({ id: p.id, left: -p.balance })).sort((a, b) => b.left - a.left)
  const creditors = people.filter(p => p.balance > 0).map(p => ({ id: p.id, left: p.balance })).sort((a, b) => b.left - a.left)
  const transfers: SettleTransfer[] = []
  let d = 0, c = 0
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].left, creditors[c].left)
    transfers.push({ from: debtors[d].id, to: creditors[c].id, amount: toPesos(amount) })
    debtors[d].left -= amount
    creditors[c].left -= amount
    if (!debtors[d].left) d++
    if (!creditors[c].left) c++
  }

  return {
    total: toPesos(total),
    people: people.map(p => ({ ...p, paid: toPesos(p.paid), share: toPesos(p.share), balance: toPesos(p.balance) })),
    transfers,
  }
}

/** $1.500 o $1.500,50: sin centavos cuando no hacen falta */
export const money = (n: number) => (Number.isInteger(Math.round(n * 100) / 100) ? fmt(n) : fmt2(n))

const nameOf = (split: Pick<Split, 'people'>, id: string) => split.people.find(p => p.id === id)?.name ?? '—'

/** Mensaje para todo el grupo, listo para WhatsApp (los *asteriscos* van en negrita) */
export function groupMessage(split: Pick<Split, 'name' | 'people' | 'expenses'>, result = computeSplit(split)): string {
  const lines = [
    `🧾 *${split.name || 'Gastos compartidos'}*`,
    `Total: ${money(result.total)} entre ${split.people.length} ${split.people.length === 1 ? 'persona' : 'personas'}`,
    '',
    '*Cuánto puso y cuánto le toca a cada uno*',
    ...result.people.map(p => `• ${p.name}: puso ${money(p.paid)}, le corresponde ${money(p.share)}`),
    '',
    '*Para quedar a mano*',
    ...(result.transfers.length
      ? result.transfers.map(t => `• ${nameOf(split, t.from)} le paga ${money(t.amount)} a ${nameOf(split, t.to)}`)
      : ['• Están todos a mano.']),
    '',
    'Calculado con Flujo',
  ]
  return lines.join('\n')
}

/** Mensaje para una persona: lo suyo y a quién pagarle o quién le paga */
export function personMessage(split: Pick<Split, 'name' | 'people' | 'expenses'>, personId: string, result = computeSplit(split)): string {
  const p = result.people.find(x => x.id === personId)
  if (!p) return ''
  const pays = result.transfers.filter(t => t.from === personId)
  const gets = result.transfers.filter(t => t.to === personId)
  const lines = [
    `Hola ${p.name}, te paso la cuenta de *${split.name || 'los gastos compartidos'}*.`,
    `Pusiste ${money(p.paid)} y te corresponde ${money(p.share)}.`,
    ...pays.map(t => `👉 Tenés que pagarle ${money(t.amount)} a ${nameOf(split, t.to)}.`),
    ...gets.map(t => `👉 ${nameOf(split, t.from)} te tiene que pagar ${money(t.amount)}.`),
    ...(!pays.length && !gets.length ? ['Estás a mano, no tenés que pagar ni cobrar nada.'] : []),
  ]
  return lines.join('\n')
}

/** Enlace que abre WhatsApp con el mensaje escrito; el destinatario se elige ahí */
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`
