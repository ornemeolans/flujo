import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { CATEGORIES, categoriesFor, getCat, normalizeCategory, txCategory, txSubcategory } from '@/utils'
import { selectors } from '@/store'
import type { Transaction } from '@shared/types'

describe('categorías', () => {
  it('separa las de ingresos y las de gastos; Otro va en las dos', () => {
    expect(categoriesFor('income').map(c => c.label)).toEqual(['Sueldo', 'Freelance', 'Cursos', 'Inversiones y rendimientos', 'Reintegros y extras', 'Otro'])
    // Los rendimientos diarios que genera la app usan esta categoría
    expect(getCat('yield').label).toBe('Inversiones y rendimientos')
    expect(categoriesFor('expense').map(c => c.label)).toEqual(['Vivienda y servicios', 'Alimentación', 'Transporte', 'Salud y cuidado personal', 'Ocio y estilo de vida', 'Educación', 'Otro'])
    // Transferencias, préstamos y pagos de tarjeta los genera la app: no se eligen
    expect(categoriesFor('expense').some(c => ['transfer', 'loan', 'card'].includes(c.id))).toBe(false)
  })

  it('los movimientos con categorías anteriores se leen con la nueva', () => {
    expect(normalizeCategory('home')).toBe('housing')
    expect(normalizeCategory('services')).toBe('housing')
    for (const old of ['entertainment', 'clothes', 'travel', 'tech']) expect(normalizeCategory(old)).toBe('leisure')
    expect(normalizeCategory('food')).toBe('food')
    expect(normalizeCategory('inexistente')).toBe('other')
    expect(normalizeCategory(undefined)).toBe('other')
    expect(getCat('home').label).toBe('Vivienda y servicios')
  })

  it('los pagos de tarjeta guardados como Servicios se muestran como pago de tarjeta', () => {
    expect(txCategory({ category: 'services', isCardPayment: true })).toBe('card')
    expect(txCategory({ category: 'services' })).toBe('housing')
  })

  it('Análisis suma juntas las categorías anteriores y la nueva, y lista sus gastos', () => {
    const tx = (id: string, category: string, amount: number, date = '2026-11-10'): Transaction =>
      ({ id, type: 'expense', amount, walletId: 'w', category, date })
    const txs = [tx('a', 'home', 100), tx('b', 'services', 50), tx('c', 'housing', 25), tx('d', 'food', 80), tx('e', 'home', 999, '2026-10-01')]
    expect(selectors.expensesByCategory(txs, 10, 2026)).toEqual([
      { category: 'housing', amount: 175 },
      { category: 'food', amount: 80 },
    ])
    expect(selectors.expensesOfCategory(txs, 10, 2026, 'housing').map(t => t.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('subcategorías: únicas, de su categoría, y las anteriores conservan el detalle', () => {
    const ids = CATEGORIES.flatMap(c => c.subs ?? []).map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(txSubcategory({ category: 'food', subcategory: 'supermarket' })?.label).toBe('Supermercado')
    // Una subcategoría que no es de la categoría se ignora
    expect(txSubcategory({ category: 'food', subcategory: 'fuel' })).toBeNull()
    expect(txSubcategory({ category: 'food' })).toBeNull()
    // Ropa, Viajes, Ocio y Tecnología eran categorías: ahora son subcategorías de Ocio y estilo de vida
    expect(txSubcategory({ category: 'clothes' })?.label).toBe('Ropa')
    expect(txSubcategory({ category: 'travel' })?.label).toBe('Viajes')
    expect(txSubcategory({ category: 'entertainment' })?.label).toBe('Salidas')
    expect(txSubcategory({ category: 'tech' })?.label).toBe('Tecnología')
    expect(txSubcategory({ category: 'home' })).toBeNull()
  })
})
