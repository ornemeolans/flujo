import { describe, expect, it } from 'vitest'
// @ts-expect-error el servidor es JS sin tipos
import { EXPENSE_CATEGORIES, EXPENSE_SUBCATEGORIES } from '../server/src/ai.js'
import { categoriesFor } from '../src/utils'

describe('categorías de la IA', () => {
  it('son exactamente las categorías de gasto que se pueden elegir en la app', () => {
    const selectable = categoriesFor('expense').map(c => c.id).sort()
    expect(Object.keys(EXPENSE_CATEGORIES).sort()).toEqual(selectable)
  })

  it('las subcategorías de la IA son exactamente las de cada categoría de la app', () => {
    const app = Object.fromEntries(categoriesFor('expense').filter(c => c.subs).map(c => [c.id, c.subs!.map(s => s.id)]))
    const server = Object.fromEntries(Object.entries(EXPENSE_SUBCATEGORIES as Record<string, object>).map(([id, subs]) => [id, Object.keys(subs)]))
    expect(server).toEqual(app)
  })
})
