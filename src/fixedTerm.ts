// Plazo fijo: el capital no rinde día a día; al vencer se acredita todo el interés,
// capital × TNA × días ÷ 365. Con renovación automática, el capital más el interés
// arranca un plazo nuevo el día del vencimiento, con la tasa vigente del banco.
// Igual que las cuotas de préstamos, el interés se registra solo al abrir la app,
// con un id determinístico para que dos dispositivos no lo dupliquen.
import { addDays, localISO } from '@shared/dates'
import type { FixedTerm, ISODate, Transaction, Wallet } from '@shared/types'

export const fixedTermMaturity = (ft: FixedTerm): ISODate => addDays(ft.start, ft.days)
export const fixedTermInterestId = (walletId: string, start: ISODate) => `pf-${walletId}-${start}`

const signed = (t: Transaction) => (t.type === 'income' ? t.amount : -t.amount)
const round2 = (n: number) => Math.round(n * 100) / 100

/** Capital del plazo: el saldo al día en que se constituye (incluye lo que entra ese día) */
export function fixedTermCapital(wallet: Wallet, transactions: Transaction[], start: ISODate = wallet.fixedTerm!.start): number {
  return transactions
    .filter(t => t.walletId === wallet.id && t.date <= start)
    .reduce((sum, t) => sum + signed(t), wallet.initialBalance ?? 0)
}

export const fixedTermInterest = (capital: number, ft: Pick<FixedTerm, 'tna' | 'days'>) =>
  capital > 0 ? round2(capital * (ft.tna / 100) * (ft.days / 365)) : 0

/**
 * Intereses vencidos que faltan registrar y plazos renovados.
 * `rateFor` da la TNA vigente de un banco para la renovación (si no la sabe, se repite la anterior).
 */
export function planFixedTerms(
  wallets: Wallet[],
  transactions: Transaction[],
  todayStr: ISODate = localISO(),
  rateFor: (entity: string | undefined) => number | undefined = () => undefined,
): { interests: Transaction[]; renewed: Wallet[] } {
  const interests: Transaction[] = []
  const renewed: Wallet[] = []
  const ids = new Set(transactions.map(t => t.id))

  for (const wallet of wallets) {
    if (!wallet.fixedTerm) continue
    let ft = wallet.fixedTerm
    const own = transactions.filter(t => t.walletId === wallet.id)
    // Un plazo por vuelta: con renovación automática puede haber vencido más de uno
    for (let guard = 0; guard < 120; guard++) {
      const maturity = fixedTermMaturity(ft)
      if (maturity > todayStr) break
      const id = fixedTermInterestId(wallet.id, ft.start)
      if (!ids.has(id)) {
        const amount = fixedTermInterest(fixedTermCapital(wallet, own, ft.start), ft)
        if (amount > 0) {
          const tx: Transaction = {
            id, type: 'income', amount, walletId: wallet.id, category: 'yield', date: maturity,
            desc: `Interés plazo fijo ${ft.days} días (TNA ${ft.tna}%)`,
            cuotas: 1, cuotaActual: 1, createdAt: maturity, fixedTermStart: ft.start,
          }
          interests.push(tx)
          own.push(tx)
          ids.add(id)
        }
      }
      if (!ft.autoRenew) break
      ft = { ...ft, start: maturity, tna: rateFor(ft.entity) ?? ft.tna }
    }
    if (ft !== wallet.fixedTerm) renewed.push({ ...wallet, fixedTerm: ft })
  }
  return { interests, renewed }
}

/** Para mostrar: vencimiento, interés a cobrar y si ya venció (sin renovar) */
export function fixedTermStatus(wallet: Wallet, transactions: Transaction[], todayStr: ISODate = localISO()) {
  const ft = wallet.fixedTerm!
  const maturity = fixedTermMaturity(ft)
  const interest = fixedTermInterest(fixedTermCapital(wallet, transactions, ft.start), ft)
  return { maturity, interest, matured: maturity <= todayStr, daysLeft: Math.max(0, Math.round((Date.parse(maturity) - Date.parse(todayStr)) / 86_400_000)) }
}

/** Texto corto para las listas: "Plazo fijo 19,25% · vence 15 Dic" y el interés a cobrar */
export function fixedTermSummary(wallet: Wallet, transactions: Transaction[], format: (d: ISODate) => string, todayStr: ISODate = localISO()) {
  const status = fixedTermStatus(wallet, transactions, todayStr)
  return {
    line: status.matured
      ? `Plazo fijo · venció el ${format(status.maturity)}`
      : `Plazo fijo ${wallet.fixedTerm!.tna}% · vence ${format(status.maturity)}`,
    pending: status.matured ? 0 : status.interest,
  }
}
