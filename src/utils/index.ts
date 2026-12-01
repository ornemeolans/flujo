import { localISO } from '@shared/dates'
import type { ISODate } from '@shared/types'

export { nanoid } from './nanoid'
export { localISO }

// ─── Currency ────────────────────────────────────────────────
/** $1.234,56 · -$1.234,56 en saldos negativos (sin "-$0" por un resto de redondeo) */
export function fmt(n: number | null | undefined, decimals = 0): string {
  const value = n ?? 0
  const abs = Math.abs(value)
  const negative = value < 0 && Number(abs.toFixed(decimals)) !== 0
  return (negative ? '-' : '') + '$' + abs.toLocaleString('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}
export const fmt2 = (n: number | null | undefined) => fmt(n, 2)

// ─── Date ────────────────────────────────────────────────────
export const MONTHS = [
  'Enero','Febrero','Marzo','Abril','Mayo','Junio',
  'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'
]
export const MONTHS_SHORT = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']

/** Hoy en hora local (ver localISO: toISOString usa UTC) */
export function today(): ISODate {
  return localISO()
}

export function formatDate(dateStr: ISODate): string {
  const d = new Date(dateStr + 'T12:00:00')
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`
}

// ─── Categories ──────────────────────────────────────────────
export interface Category {
  id: string
  icon: string
  label: string
  color: string
  /** income/expense: se eligen al cargar · both: en los dos · system: las genera la app */
  kind: 'income' | 'expense' | 'both' | 'system'
  /** Qué entra, para la ayuda y para la IA que sugiere categorías */
  hint?: string
  /** Subcategorías opcionales: los ids son únicos entre todas las categorías */
  subs?: Subcategory[]
}

export interface Subcategory {
  id: string
  label: string
}

export const CATEGORIES: Category[] = [
  // Ingresos
  { id: 'salary',    icon: '💼', label: 'Sueldo',                     color: '#178C9E', kind: 'income',  hint: 'Cobro principal en relación de dependencia' },
  { id: 'freelance', icon: '🧑‍💻', label: 'Freelance',                  color: '#2BB0C4', kind: 'income',  hint: 'Honorarios, clientes o trabajos puntuales' },
  { id: 'course',    icon: '🎓', label: 'Cursos',                     color: '#C2A878', kind: 'income',  hint: 'Cursos, clases o talleres que dictás' },
  { id: 'yield',     icon: '📈', label: 'Inversiones y rendimientos', color: '#2E9E8A', kind: 'income',  hint: 'Intereses, rendimientos de cuentas remuneradas, plazos fijos o dividendos' },
  { id: 'refunds',   icon: '🎁', label: 'Reintegros y extras',        color: '#7D5BA6', kind: 'income',  hint: 'Devoluciones, promos, regalos o reembolsos' },
  // Gastos
  { id: 'housing',   icon: '🏠', label: 'Vivienda y servicios',       color: '#A3296B', kind: 'expense', hint: 'Alquiler, expensas, luz, gas, agua, internet, telefonía y seguros', subs: [
    { id: 'rent', label: 'Alquiler' }, { id: 'hoa', label: 'Expensas' }, { id: 'power', label: 'Luz' },
    { id: 'gas', label: 'Gas' }, { id: 'water', label: 'Agua' }, { id: 'internet', label: 'Internet y telefonía' },
    { id: 'home-insurance', label: 'Seguros' },
  ] },
  { id: 'food',      icon: '🛒', label: 'Alimentación',               color: '#178C9E', kind: 'expense', hint: 'Supermercado, almacén, verdulería, carnicería y comida afuera', subs: [
    { id: 'supermarket', label: 'Supermercado' }, { id: 'grocery', label: 'Almacén y verdulería' },
    { id: 'butcher', label: 'Carnicería' }, { id: 'eatout', label: 'Comida afuera y delivery' },
  ] },
  { id: 'transport', icon: '🚗', label: 'Transporte',                 color: '#C2A878', kind: 'expense', hint: 'Combustible, transporte público, peajes, estacionamiento y mantenimiento del auto', subs: [
    { id: 'fuel', label: 'Combustible' }, { id: 'transit', label: 'Transporte público' }, { id: 'taxi', label: 'Taxi y apps' },
    { id: 'parking', label: 'Peajes y estacionamiento' }, { id: 'carcare', label: 'Mantenimiento del auto' },
  ] },
  { id: 'health',    icon: '🩺', label: 'Salud y cuidado personal',   color: '#4F9A7A', kind: 'expense', hint: 'Obra social o prepaga, farmacia, médicos, gimnasio, peluquería, uñas, depilación y estética', subs: [
    { id: 'insurance', label: 'Obra social o prepaga' }, { id: 'pharmacy', label: 'Farmacia' }, { id: 'doctor', label: 'Consultas médicas' },
    { id: 'gym', label: 'Gimnasio' }, { id: 'hygiene', label: 'Higiene y cuidado' },
    { id: 'hair', label: 'Peluquería' }, { id: 'nails', label: 'Manicura y uñas' }, { id: 'waxing', label: 'Depilación' },
    { id: 'beauty', label: 'Estética (cejas, pestañas, faciales)' }, { id: 'makeup', label: 'Maquillaje y cosmética' },
  ] },
  { id: 'leisure',   icon: '🎉', label: 'Ocio y estilo de vida',      color: '#D2559A', kind: 'expense', hint: 'Salidas, suscripciones, viajes, ropa y hobbies', subs: [
    { id: 'outings', label: 'Salidas' }, { id: 'subscriptions', label: 'Suscripciones' }, { id: 'trips', label: 'Viajes' },
    { id: 'clothing', label: 'Ropa' }, { id: 'hobbies', label: 'Hobbies' }, { id: 'gadgets', label: 'Tecnología' },
  ] },
  { id: 'education', icon: '📚', label: 'Educación',                  color: '#3A6E8F', kind: 'expense', hint: 'Cursos, cuotas, libros o capacitaciones', subs: [
    { id: 'courses', label: 'Cursos' }, { id: 'tuition', label: 'Cuotas' }, { id: 'books', label: 'Libros' }, { id: 'training', label: 'Capacitaciones' },
  ] },
  { id: 'other',     icon: '📦', label: 'Otro',                       color: '#9A8F7A', kind: 'both' },
  // Las genera la app
  { id: 'transfer',  icon: '↔️', label: 'Transferencia',              color: '#7F9496', kind: 'system' },
  { id: 'loan',      icon: '🏛️', label: 'Préstamo',                   color: '#8A1F59', kind: 'system' },
  { id: 'card',      icon: '💳', label: 'Pago de tarjeta',            color: '#B08D4F', kind: 'system' },
]

// Categorías anteriores: los movimientos guardados no se reescriben, se leen con la nueva
const LEGACY_CATEGORIES: Record<string, string> = {
  home: 'housing',
  services: 'housing',
  entertainment: 'leisure',
  clothes: 'leisure',
  travel: 'leisure',
  tech: 'leisure',
}

/** Id vigente de una categoría (convierte las anteriores; las desconocidas pasan a Otro) */
export function normalizeCategory(id: string | undefined): string {
  if (!id) return 'other'
  const current = LEGACY_CATEGORIES[id] ?? id
  return CATEGORIES.some(c => c.id === current) ? current : 'other'
}

/** Categoría de un movimiento (los pagos de tarjeta se guardaban como Servicios) */
export function txCategory(tx: { category: string; isCardPayment?: boolean }): string {
  return tx.isCardPayment ? 'card' : normalizeCategory(tx.category)
}

export function getCat(id: string): Category {
  const current = normalizeCategory(id)
  return CATEGORIES.find(c => c.id === current)!
}

// Categorías anteriores que pasan a ser una subcategoría de la nueva
const LEGACY_SUBCATEGORIES: Record<string, string> = {
  entertainment: 'outings',
  clothes: 'clothing',
  travel: 'trips',
  tech: 'gadgets',
}

/** Subcategoría de un movimiento, solo si pertenece a su categoría (o la deduce de una categoría anterior) */
export function txSubcategory(tx: { category: string; subcategory?: string; isCardPayment?: boolean }): Subcategory | null {
  const subs = getCat(txCategory(tx)).subs ?? []
  const id = tx.subcategory ?? LEGACY_SUBCATEGORIES[tx.category]
  return subs.find(s => s.id === id) ?? null
}

/** Las que se pueden elegir al cargar un ingreso o un gasto */
export const categoriesFor = (type: 'income' | 'expense') =>
  CATEGORIES.filter(c => c.kind === type || c.kind === 'both')

// ─── Wallet types ────────────────────────────────────────────
export const WALLET_TYPES: { id: string; icon: string; label: string }[] = [
  { id: 'cash',    icon: '💵', label: 'Efectivo' },
  { id: 'virtual', icon: '📱', label: 'Virtual (Mercado Pago, etc.)' },
  { id: 'bank',    icon: '🏦', label: 'Banco / Caja de ahorro' },
  { id: 'savings', icon: '💰', label: 'Ahorros / Inversión / Plazo fijo' },
  { id: 'other',   icon: '🔷', label: 'Otro' },
]

export const WALLET_ICONS: string[] = ['💵','📱','🏦','💳','💰','🪙','💎','🌟','🔷','🎯','🏧','💹','🐷','🦊','🏴','⚡']
export const CARD_ICONS: string[]   = ['💳','🔵','⬜','🟡','⚫','🔶','💎','🌟','🔷','🎯','🏧','💹','🟢','🔴','🟣','🟠']

export const PALETTE: string[] = [
  '#178C9E','#A3296B','#C2A878','#2BB0C4','#D2559A',
  '#3A6E8F','#7D5BA6','#C7754F','#4F9A7A','#B08D4F',
  '#2E9E8A','#8A1F59','#127684','#7F9496','#9A8F7A',
]