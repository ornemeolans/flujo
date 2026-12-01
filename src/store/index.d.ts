// Tipos del store (index.js), para usarlo desde TypeScript mientras se migra.
import type { UseBoundStore, StoreApi } from 'zustand'
import type { CreditCard, ISODate, Loan, MonthRef, Split, Transaction, Wallet } from '@shared/types'

export interface FlujoState {
  wallets: Wallet[]
  cards: CreditCard[]
  transactions: Transaction[]
  loans: Loan[]
  splits: Split[]
  loading: boolean
  currentMonth: number
  currentYear: number

  loadAll(): Promise<void>
  /** Aplica la TNA automática a las billeteras que la tienen activada; devuelve cuántas cambiaron */
  refreshAutoRates(fetcher?: typeof fetch): Promise<number>
  refresh(): Promise<void>
  saveTransactions(list: Partial<Transaction>[]): Promise<void>
  loadDemo(): Promise<void>
  clearDemo(): Promise<void>
  setMonth(month: number, year: number): void

  saveWallet(data: Partial<Wallet>): Promise<Wallet>
  deleteWallet(id: string): Promise<void>
  saveCard(data: Partial<CreditCard>): Promise<CreditCard>
  setCardCloseOverride(cardId: string, month: number, year: number, day: number | null): Promise<void>
  deleteCard(id: string): Promise<void>
  saveLoan(data: Partial<Loan>): Promise<Loan>
  deleteLoan(id: string): Promise<void>
  saveTransaction(data: Partial<Transaction>): Promise<Transaction>
  deleteTransaction(id: string): Promise<void>
  saveSplit(data: Partial<Split>): Promise<Split>
  deleteSplit(id: string): Promise<void>
  transfer(args: { fromId: string; toId: string; amount: number; date?: ISODate; desc?: string }): Promise<void>
  payCard(args: { cardId: string; fromWalletId: string; amount: number; month: number; year: number; date?: ISODate }): Promise<void>
}

export const useStore: UseBoundStore<StoreApi<FlujoState>>

export function tnaForDate(wallet: Wallet, dateStr: ISODate): number | undefined
export function planYields(wallets: Wallet[], transactions: Transaction[], todayStr?: ISODate): { writes: Transaction[]; removals: string[] }
export function migrateSavings(wallets: Wallet[]): Promise<Wallet[]>

export interface CardPeriod extends MonthRef {
  closeDay: number
  label: 'resumen actual' | 'resumen siguiente'
}

export interface CardLineItem {
  tx: Transaction
  cuotaNum: number
  cuotaTotal: number
  lineAmount: number
  paid: boolean
}

export const selectors: {
  walletBalance(wallet: Wallet, transactions: Transaction[]): number
  sortByRecent(transactions: Transaction[]): Transaction[]
  sortByBalance(wallets: Wallet[], transactions: Transaction[]): Wallet[]
  sortForPayment(wallets: Wallet[], transactions: Transaction[]): Wallet[]
  isSavings(wallet: Wallet): boolean
  totalBalance(wallets: Wallet[], transactions: Transaction[]): number
  totalSavings(wallets: Wallet[], transactions: Transaction[]): number
  walletMonthlyYield(wallet: Wallet, transactions: Transaction[]): number
  totalMonthlyYield(wallets: Wallet[], transactions: Transaction[]): number
  periodKey(ref: MonthRef): string
  closeDayFor(card: CreditCard, month: number, year: number): number
  addMonths(ref: MonthRef, n: number): MonthRef
  cardPeriod(card: CreditCard, date: ISODate): CardPeriod
  cmpPeriod(a: MonthRef, b: MonthRef): -1 | 0 | 1
  cardPeriodItems(card: CreditCard, transactions: Transaction[], month: number, year: number): CardLineItem[]
  cardPeriodTotal(card: CreditCard, transactions: Transaction[], month: number, year: number): number
  monthTransactions(transactions: Transaction[], month: number, year: number): Transaction[]
  isTransfer(t: Transaction): boolean
  countsInTotals(t: Transaction): boolean
  monthTotals(transactions: Transaction[], month: number, year: number): { income: number; expense: number }
  expensesByCategory(transactions: Transaction[], month: number, year: number): { category: string; amount: number }[]
  expensesOfCategory(transactions: Transaction[], month: number, year: number, category: string): Transaction[]
  paymentLabel(walletId: string, wallets: Wallet[], cards: CreditCard[]): string
}
