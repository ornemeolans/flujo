// Modelos de datos compartidos entre la PWA y el servidor.
// Todo registro sincronizado lleva updatedAt/deletedAt (last-write-wins + borrado lógico).

/** Fecha local 'YYYY-MM-DD' */
export type ISODate = string

export interface SyncMeta {
  updatedAt?: number
  deletedAt?: number | null
}

export interface Wallet extends SyncMeta {
  id: string
  name: string
  type: 'cash' | 'virtual' | 'bank' | 'savings' | 'other'
  initialBalance: number
  icon?: string
  color?: string
  tnaEnabled?: boolean
  tna?: number
  /** Tasas anteriores: cada una rige desde `from` */
  tnaHistory?: { tna: number; from: ISODate }[]
  tnaChangedAt?: ISODate
  /** La TNA se actualiza sola desde esta fuente (id de RATE_SOURCES en src/rates.ts) */
  tnaAuto?: string
  /** Plazo fijo: rinde todo al vencer, no día a día */
  fixedTerm?: FixedTerm
  /** Ya pasó por la migración a Ahorros: no se vuelve a clasificar por nombre */
  savingsReviewed?: boolean
  /** Entidad del BCRA (Régimen de Transparencia) */
  entityCode?: number
  entityName?: string
  /** Ya se revisó su vínculo con una entidad: no se vuelve a preguntar */
  entityReviewed?: boolean
  createdAt?: ISODate
}

export interface FixedTerm {
  /** Día en que se constituye: el capital es el saldo de ese día */
  start: ISODate
  days: number
  tna: number
  /** Banco (nombre legal del BCRA), para tomar su tasa al renovar */
  entity?: string
  bankName?: string
  /** Al vencer, capital + interés arrancan otro plazo igual */
  autoRenew?: boolean
}

export interface CreditCard extends SyncMeta {
  id: string
  name: string
  /** Día de cierre habitual del resumen */
  closeDay: number
  /** Cierres puntuales por resumen: { 'YYYY-MM': día } */
  closeOverrides?: Record<string, number>
  icon?: string
  color?: string
  createdAt?: ISODate
  /** Entidad y producto del BCRA (ej: "Visa Gold") */
  entityCode?: number
  entityName?: string
  product?: string
  entityReviewed?: boolean
}

export interface Transaction extends SyncMeta {
  id: string
  type: 'income' | 'expense'
  amount: number
  /** Billetera o tarjeta */
  walletId: string
  category: string
  /** Opcional: id de una de las subcategorías de la categoría */
  subcategory?: string
  date: ISODate
  desc?: string
  cuotas?: number
  cuotaActual?: number
  createdAt?: ISODate
  /** Momento de carga (ms): ordena los movimientos de un mismo día */
  createdTime?: number
  /** Tarjeta: cuotas ya pagadas en resúmenes */
  paidCuotas?: number
  isYield?: boolean
  /** Rendimiento corregido a mano: no se recalcula */
  yieldManual?: boolean
  /** Interés de un plazo fijo: el día en que se constituyó */
  fixedTermStart?: ISODate
  isTransfer?: boolean
  transferPairId?: string | null
  isCardPayment?: boolean
  keepsCardExpenses?: boolean
  loanId?: string
  loanCuota?: number
}

export interface RateChange {
  /** Primera cuota a la que aplica la nueva TNA */
  fromCuota: number
  tna: number
}

export interface Loan extends SyncMeta {
  id: string
  name: string
  walletId: string
  /** Monto pedido */
  principal: number
  /** Cantidad total de cuotas */
  cuotas: number
  /** Cuotas ya pagadas al cargarlo en la app (no se debitan) */
  paidBefore: number
  /** Vencimiento de la cuota paidBefore + 1 */
  firstDue: ISODate
  /** fixed: cuota informada por el banco · tna: sistema francés calculado */
  mode: 'fixed' | 'tna'
  cuotaAmount: number
  tna: number
  /** Sumar 21% de IVA sobre los intereses */
  iva: boolean
  /** aparte: cuota pura fija + IVA sobre el interés (bancos) · incluido: cuota total fija con el IVA dentro de la tasa (financieras como GOcuotas). Sin valor = aparte */
  ivaMode?: 'aparte' | 'incluido'
  /** Si vence sábado o domingo se debita el lunes. Sin valor = sí */
  weekendShift?: boolean
  /** Entidad que otorga el préstamo (BCRA o escrita a mano) */
  entityCode?: number
  entityName?: string
  lenderKind?: 'bank' | 'fintech'
  rateChanges?: RateChange[]
  credited: boolean
  creditDate?: ISODate
  createdAt?: ISODate
}

export interface MonthRef {
  /** 0-11 */
  month: number
  year: number
}

// ─── Dividir gastos con amigos ──────────────────────────────
export interface SplitPerson {
  id: string
  name: string
}

export interface SplitExpense {
  id: string
  desc: string
  amount: number
  /** Persona que pagó */
  paidBy: string
  /** Entre quiénes se divide en partes iguales */
  among: string[]
}

export interface Split extends SyncMeta {
  id: string
  name: string
  date: ISODate
  people: SplitPerson[]
  expenses: SplitExpense[]
  createdAt?: ISODate
}
