import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import bcra from '../tests/fixtures/bcra.json' with { type: 'json' }

// Los tests que miran "el mes actual" necesitan que ya tenga movimientos: a principio de
// mes (la demo todavía no tiene gastos ni rendimientos) el reloj se fija a mitad del mes anterior.
// Devuelve el "ahora" que ve la app, para calcular fechas relativas igual que ella.
async function midMonth(page: Page): Promise<number> {
  const now = new Date()
  if (now.getDate() >= 12) return now.getTime()
  const fixed = new Date(now.getFullYear(), now.getMonth() - 1, 20, 15)
  await page.clock.setFixedTime(fixed)
  return fixed.getTime()
}

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name })

// La API del BCRA se responde con un extracto real: los tests no dependen de que esté en línea
test.beforeEach(async ({ page }) => {
  await page.route('https://api.bcra.gob.ar/transparencia/v1.0/**', route => {
    const url = route.request().url()
    const results = url.includes('TarjetasCredito') ? bcra.cards : url.includes('Prestamos') ? bcra.loans : bcra.accounts
    return route.fulfill({ json: { status: 200, results } })
  })
})

test('demo: carga datos de ejemplo y el préstamo debita sus cuotas solo', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Probar con datos de ejemplo' }).click()
  await expect(page.getByText('Estás viendo datos de ejemplo')).toBeVisible()
  await expect(page.getByText('Banco Galicia').first()).toBeVisible()

  await nav(page, 'Cuentas').click()
  await expect(page.getByText('Préstamo personal Banco Nación')).toBeVisible()
  await expect(page.getByText(/Cuota \d+ de 12/)).toBeVisible()

  // El cronograma marca como debitadas las cuotas que ya vencieron
  await page.getByRole('button', { name: /Préstamo personal Banco Nación/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar Préstamo' })
  await dialog.getByRole('button', { name: 'Ver cronograma' }).click()
  await expect(dialog.getByText(/✓/).first()).toBeVisible()
  await page.keyboard.press('Escape')

  // Borrar la demo deja la app vacía
  await nav(page, 'Inicio').click()
  await page.getByRole('button', { name: 'Borrar y empezar' }).click()
  await expect(page.getByRole('button', { name: 'Probar con datos de ejemplo' })).toBeVisible()
})

test('crear una billetera y un préstamo desde cero', async ({ page }) => {
  await page.goto('/wallets')
  await page.getByRole('button', { name: 'Nueva: Mis billeteras' }).click()
  await page.getByRole('button', { name: 'No está en la lista: cargarla a mano' }).click()
  const wallet = page.getByRole('dialog', { name: 'Nueva billetera' })
  await wallet.getByLabel('Nombre').fill('Banco')
  await wallet.getByLabel('Saldo Inicial').fill('500000')
  await wallet.getByRole('button', { name: 'Crear billetera' }).click()
  await expect(wallet).toBeHidden()

  await page.getByRole('button', { name: 'Nuevo: Préstamos' }).click()
  const loan = page.getByRole('dialog', { name: 'Nuevo Préstamo' })
  await loan.getByLabel('Nombre').fill('Préstamo e2e')
  await loan.getByLabel('Monto pedido').fill('600000')
  await loan.getByLabel('Cuotas', { exact: true }).fill('6')
  await loan.getByLabel('Cuota mensual').fill('120000')
  // Primer vencimiento dentro de un mes: no debe debitar nada todavía
  const due = new Date(); due.setMonth(due.getMonth() + 1)
  await loan.getByLabel('1er vencimiento').fill(due.toISOString().slice(0, 10))
  await expect(loan.getByText(/6 cuota\(s\) por pagar · Restan \$720\.000,00/)).toBeVisible()
  await loan.getByRole('button', { name: 'Agregar préstamo' }).click()
  await expect(loan).toBeHidden()

  await expect(page.getByText('Préstamo e2e')).toBeVisible()
  await expect(page.getByText('Cuota 1 de 6 · Débito desde Banco')).toBeVisible()
  // Saldo: 500.000 + 600.000 acreditados
  await expect(page.getByText('$1.100.000,00')).toBeVisible()
})

test('BCRA: elegir bancos y tarjetas al empezar', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Elegir mis bancos y tarjetas' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Buscar banco o billetera').fill('galicia')
  await dialog.getByRole('button', { name: /^Banco Galicia/ }).click()
  await dialog.getByLabel('Buscar banco o billetera').fill('')
  await dialog.getByRole('button', { name: /^Mercado Pago/ }).click()
  await dialog.getByRole('button', { name: 'Continuar con 2' }).click()

  const galicia = dialog.getByRole('region', { name: 'Banco Galicia' })
  await galicia.getByLabel('Saldo actual').fill('150000')
  await galicia.getByRole('radiogroup', { name: 'Ícono' }).getByRole('radio', { name: '🐷' }).click()
  await galicia.getByRole('radiogroup', { name: 'Color' }).getByRole('radio').nth(3).click()
  await galicia.getByLabel('Agregar tarjeta de Banco Galicia').selectOption('Visa Gold')
  await dialog.getByRole('button', { name: 'Guardar todo' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Falta el día de cierre')
  await galicia.getByLabel('Día de cierre de Visa Gold').fill('20')
  await dialog.getByRole('button', { name: 'Guardar todo' }).click()
  await expect(dialog).toBeHidden()

  await nav(page, 'Cuentas').click()
  await expect(page.getByText('$150.000,00').first()).toBeVisible()
  await expect(page.getByText('Mercado Pago', { exact: true })).toBeVisible()
  await expect(page.getByText('Visa Gold Galicia')).toBeVisible()
  await expect(page.getByText('🐷')).toBeVisible()
})

test('BCRA: desde Inicio, agregar billetera o tarjeta también usa la lista', async ({ page }) => {
  await page.goto('/')
  const section = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) })
  await section('Tarjetas de crédito').getByRole('button', { name: '+ Agregar' }).click()
  await expect(page.getByRole('dialog', { name: 'Nueva tarjeta' }).getByLabel('Buscar banco o billetera')).toBeVisible()
  await page.keyboard.press('Escape')
  await section('Billeteras').getByRole('button', { name: '+ Agregar' }).click()
  await expect(page.getByRole('dialog', { name: 'Nueva billetera' }).getByLabel('Buscar banco o billetera')).toBeVisible()
})

test('BCRA: una tarjeta de la lista solo pide el día de cierre', async ({ page }) => {
  await page.goto('/wallets')
  await page.getByRole('button', { name: 'Nueva: Tarjetas de crédito' }).click()
  await page.getByRole('button', { name: /^Banco Nación/ }).click()
  await page.getByRole('dialog').getByRole('button').filter({ hasText: /^💳/ }).first().click()
  const card = page.getByRole('dialog', { name: 'Nueva tarjeta' })
  await expect(card.getByLabel('Nombre')).toHaveCount(0)
  await card.getByLabel('Día de Cierre').fill('15')
  await card.getByRole('button', { name: 'Crear tarjeta' }).click()
  await expect(card).toBeHidden()
  await expect(page.getByText(/Nación$/).first()).toBeVisible()
})

test('BCRA: vincular billeteras y tarjetas ya cargadas', async ({ page }) => {
  await page.goto('/wallets?demo=1')
  await page.getByRole('button', { name: 'Revisar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Vincular con tu banco' })
  await expect(dialog.getByLabel('Entidad de Banco Galicia')).toHaveValue('7')
  await expect(dialog.getByLabel('Entidad de Visa Galicia')).toHaveValue('7')
  // Galicia tiene varias Visa y el nombre no dice cuál: se elige a mano
  await expect(dialog.getByLabel('Tarjeta de Visa Galicia')).toHaveValue('')
  await dialog.getByLabel('Tarjeta de Visa Galicia').selectOption('Visa Gold')
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Revisar' })).toHaveCount(0)

  // Ya revisadas, se pueden volver a vincular: el vínculo actual viene marcado
  await page.getByRole('button', { name: 'Vincular cuentas y tarjetas con su banco' }).click()
  const again = page.getByRole('dialog', { name: 'Vincular con tu banco' })
  await expect(again.getByLabel('Entidad de Mercado Pago')).not.toHaveValue('')
  await again.getByLabel('Entidad de Mercado Pago').selectOption({ label: 'Ualá' })
  await again.getByRole('button', { name: 'Guardar' }).click()
  await expect(again).toBeHidden()
  await expect(page.getByText('Ualá', { exact: true })).toBeVisible()
})

test('préstamo de GOcuotas: cuota fija con IVA y sin correr el domingo', async ({ page }) => {
  await page.goto('/wallets?demo=1')
  await page.getByRole('button', { name: 'Nuevo: Préstamos' }).click()
  const loan = page.getByRole('dialog', { name: 'Nuevo Préstamo' })
  await loan.getByRole('button', { name: 'Elegir la entidad' }).click()
  await loan.getByLabel('Buscar banco o billetera').fill('gocuotas')
  await loan.getByRole('button', { name: /^GOcuotas \(Finanzas Digitales\)/ }).click()
  await expect(loan.getByLabel('Nombre', { exact: true })).toHaveValue('Préstamo GOcuotas (Finanzas Digitales)')
  await expect(loan.getByRole('switch', { name: 'Si vence sábado o domingo, se debita el lunes' })).toHaveAttribute('aria-checked', 'false')

  await loan.getByLabel('Monto pedido').fill('61000')
  await loan.getByLabel('Cuotas', { exact: true }).fill('3')
  await loan.getByRole('button', { name: 'Calcular con la TNA' }).click()
  await loan.getByLabel('TNA (%)').fill('179')
  await expect(loan.getByRole('button', { name: 'Cuota fija con IVA' })).toHaveAttribute('aria-pressed', 'true')
  await loan.getByLabel('1er vencimiento').fill('2026-12-06')
  await expect(loan.getByText('Próxima cuota: $28.077,45 el 6 Dic', { exact: false })).toBeVisible()

  // Con el criterio de los bancos cambia el valor y la fecha pasa al lunes
  await loan.getByRole('button', { name: 'IVA aparte' }).click()
  await loan.getByRole('switch', { name: 'Si vence sábado o domingo, se debita el lunes' }).click()
  await expect(loan.getByText('Próxima cuota: $28.590,51 el 7 Dic', { exact: false })).toBeVisible()
})

test('categorías: el formulario muestra las de gasto o las de ingreso según el tipo', async ({ page }) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: 'Nueva transacción' }).click()
  const dialog = page.getByRole('dialog')
  const categories = dialog.getByRole('radiogroup', { name: 'Categoría' })
  await expect(categories.getByRole('radio', { name: 'Vivienda y servicios' })).toBeVisible()
  await expect(categories.getByRole('radio', { name: 'Sueldo' })).toHaveCount(0)
  await categories.getByRole('radio', { name: 'Ocio y estilo de vida' }).click()
  await expect(dialog.getByText('Salidas, suscripciones, viajes, ropa y hobbies')).toBeVisible()
  await dialog.getByRole('button', { name: /Ingreso/ }).click()
  await expect(categories.getByRole('radio', { name: 'Sueldo' })).toHaveAttribute('aria-checked', 'true')
  await expect(categories.getByRole('radio', { name: 'Vivienda y servicios' })).toHaveCount(0)
})

test('análisis: tocar una categoría muestra sus gastos del mes', async ({ page }) => {
  await midMonth(page)
  await page.goto('/analytics?demo=1')
  await page.getByRole('button', { name: /^Ver los gastos de Alimentación/ }).click()
  const dialog = page.getByRole('dialog', { name: /Alimentación/ })
  await expect(dialog.getByText(/\d+ gastos? en /)).toBeVisible()
  await expect(dialog.getByRole('button').filter({ hasText: /\$/ }).first()).toBeVisible()
})

test('el medio de pago propuesto es la billetera con más saldo', async ({ page }) => {
  await page.goto('/?demo=1')
  // Efectivo pasa a ser la de más saldo
  await page.getByRole('button', { name: 'Nueva transacción' }).click()
  let form = page.getByRole('dialog')
  await form.getByRole('button', { name: /Ingreso/ }).click()
  await form.getByLabel('Monto').fill('50000000')
  await form.getByLabel('Medio de Pago').selectOption({ label: '💵 Efectivo' })
  await form.getByRole('button', { name: 'Registrar' }).click()

  await page.getByRole('button', { name: 'Nueva transacción' }).click()
  form = page.getByRole('dialog')
  await expect(form.getByLabel('Medio de Pago').locator('option:checked')).toHaveText('💵 Efectivo')
})

test('rendimientos: TNA automática de Mercado Pago y corrección a mano', async ({ page }) => {
  const now = await midMonth(page)
  let calls = 0
  await page.route('https://api.argentinadatos.com/**', route => {
    calls++
    const last = route.request().url().endsWith('/ultimo')
    const day = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10)
    return route.fulfill({ json: [{ fondo: 'Mercado Fondo - Clase A', fecha: last ? day(1) : day(2), vcp: last ? 100 * (1 + 0.1843 / 365) : 100 }] })
  })
  await page.goto('/wallets?demo=1')
  await page.getByRole('button', { name: /Mercado Pago/ }).first().click()
  const form = page.getByRole('dialog', { name: /Editar/ })
  await form.getByRole('switch', { name: 'Actualizar la TNA sola' }).click()
  await expect(form.getByLabel('De dónde sale la tasa')).toHaveValue('mercado-fondo')
  await expect(form.getByLabel('TNA (%)')).toBeDisabled()
  await form.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(form).toBeHidden()
  expect(calls).toBe(2)
  await page.getByRole('button', { name: /Mercado Pago/ }).first().click()
  await expect(page.getByRole('dialog').getByLabel('TNA (%)')).toHaveValue('18.43')
  await page.keyboard.press('Escape')

  // Un rendimiento corregido a mano queda fijo
  await page.goto('/transactions')
  await page.getByRole('button', { name: /Rendimiento diario/ }).first().click()
  const tx = page.getByRole('dialog')
  await expect(tx.getByRole('note')).toContainText('Rendimiento calculado por Flujo')
  await tx.getByLabel('Monto').fill('123.45')
  await tx.getByRole('button', { name: 'Guardar cambios' }).click()
  await page.getByRole('button', { name: /Rendimiento diario/ }).filter({ hasText: '123' }).first().click()
  await expect(page.getByRole('dialog').getByRole('note')).toContainText('Monto corregido a mano')
})

test('plazo fijo: elegir el banco completa la tasa y muestra cuánto se cobra al vencer', async ({ page }) => {
  await page.route('https://api.argentinadatos.com/**', route => route.fulfill({ json: [
    { entidad: 'BANCO DE LA NACION ARGENTINA', tnaClientes: 0.1925 },
    { entidad: 'BANCO DE GALICIA Y BUENOS AIRES S.A.', tnaClientes: 0.1825 },
  ] }))
  await page.goto('/wallets')
  await page.getByRole('button', { name: 'Nueva: Mis billeteras' }).click()
  await page.getByRole('button', { name: 'No está en la lista: cargarla a mano' }).click()
  // Al elegir Ahorros, el título pasa a "Nueva cuenta de ahorro"
  const form = page.getByRole('dialog')
  await form.getByLabel('Nombre').fill('Plazo fijo Nación')
  await form.getByLabel('Tipo').selectOption('savings')
  await form.getByLabel('Saldo Inicial').fill('1000000')
  await form.getByLabel('Rendimiento').selectOption('fixed')
  await form.getByLabel('Banco').selectOption({ label: 'Banco de la Nacion Argentina · 19.25%' })
  await expect(form.getByLabel('TNA del plazo fijo (%)')).toHaveValue('19.25')
  // 1.000.000 × 19,25% × 30 ÷ 365
  await expect(form.getByRole('status')).toContainText('vas a cobrar +$15.821,92 de interés sobre $1.000.000,00')
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map(v => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([])
  await form.getByRole('button', { name: /Crear/ }).click()
  await expect(form).toBeHidden()
  await expect(page.getByText(/Plazo fijo 19.25% · vence/)).toBeVisible()
  await expect(page.getByText('+$15.821,92 al vencer')).toBeVisible()
})

test('conciliar con el reporte de Mercado Pago: rendimientos reales y movimientos que faltan', async ({ page }) => {
  // Reporte inventado con el formato real: hora -04, rendimientos de a dos filas
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
  const csv = [
    'SOURCE_ID;PAYMENT_METHOD_TYPE;TRANSACTION_TYPE;TRANSACTION_AMOUNT;TRANSACTION_DATE;FEE_AMOUNT;SETTLEMENT_DATE;REAL_AMOUNT;TAXES_AMOUNT;BUSINESS_UNIT;SUB_UNIT;MONEY_RELEASE_DATE',
    `y1;;SETTLEMENT;150.00;${day(3)}T23:50:00.000-04:00;0.00;${day(3)}T23:50:00.000-04:00;150.00;0.00;;;`,
    `y1;;SETTLEMENT;0.50;${day(3)}T23:50:00.000-04:00;0.00;${day(3)}T23:50:00.000-04:00;0.50;0.00;;;`,
    `m1;available_money;SETTLEMENT;-4321.00;${day(2)}T12:00:00.000-04:00;0.00;${day(2)}T12:00:00.000-04:00;-4321.00;0.00;Mercado Pago;QR;`,
  ].join('\n')

  await page.goto('/wallets?demo=1')
  await page.getByRole('button', { name: /Mercado Pago/ }).first().click()
  await page.getByRole('button', { name: /Conciliar con el reporte de Mercado Pago/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Conciliar con Mercado Pago' })
  await dialog.getByLabel(/Elegir el reporte/).setInputFiles({ name: 'settlement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })

  const yields = dialog.getByRole('region', { name: 'Rendimientos' })
  await expect(yields).toContainText('Mercado Pago $150,50')
  await yields.getByRole('button', { name: 'Usar los montos de Mercado Pago' }).click()
  await expect(dialog.getByRole('status')).toContainText('Listo')
  await expect(yields).toContainText('Ya coinciden')

  const moves = dialog.getByRole('region', { name: 'Movimientos' })
  await expect(moves).toContainText('-$4.321,00')
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map(v => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([])
  await moves.getByRole('button', { name: 'Agregar' }).click()
  await expect(moves).toContainText('No hay diferencias para corregir')
})

test('préstamo: pagar la próxima cuota antes del vencimiento', async ({ page }) => {
  await page.goto('/wallets?demo=1')
  await page.getByRole('button', { name: /Préstamo personal Banco Nación/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar Préstamo' })
  const next = dialog.getByRole('region', { name: 'Próxima cuota' })
  // Las cuotas vencidas ya se debitaron solas: la próxima es la primera sin pagar
  await expect(next).toContainText(/Cuota \d+ de 12/)
  const n = Number((await next.textContent())!.match(/Cuota (\d+) de 12/)![1])
  await next.getByRole('button', { name: 'Pagar antes' }).click()
  await expect(next.getByLabel('Fecha del pago')).not.toHaveValue('')
  await next.getByRole('button', { name: 'Registrar el pago' }).click()
  // Queda paga: la próxima pasa a ser la siguiente
  await expect(next).toContainText(`Cuota ${n + 1} de 12`)
  await page.keyboard.press('Escape')
  await expect(page.getByText(`Cuota ${n + 1} de 12`)).toBeVisible()
  await page.goto('/transactions')
  await expect(page.getByText(`Cuota ${n}/12 · Préstamo personal Banco Nación (adelantada)`)).toBeVisible()
})

test('sesión: se renueva al abrir la app y, si venció, lo avisa en cualquier pantalla', async ({ page }) => {
  let expired = false
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/me') {
      return expired
        ? route.fulfill({ status: 401, json: { error: 'Sesión vencida, volvé a iniciar sesión' } })
        : route.fulfill({ json: { token: 'renovado', user: { id: 'u', email: 'a@b.c', emailVerified: true } } })
    }
    if (path === '/api/config') return route.fulfill({ json: { aiEnabled: true, googleClientId: null } })
    return route.fulfill({ json: { cursor: 0, changes: [] } })
  })
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('flujo.session', JSON.stringify({ token: 'viejo', user: { id: 'u', email: 'a@b.c', emailVerified: true } })))
  await page.reload()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('flujo.session')!).token)).toBe('renovado')

  expired = true
  await page.reload()
  const banner = page.getByRole('status').filter({ hasText: 'Tu sesión venció' })
  await expect(banner).toBeVisible()
  // Sigue avisando aunque se cierre y se vuelva a abrir la app
  await page.reload()
  await expect(banner).toBeVisible()
  await nav(page, 'Análisis').click()
  await expect(banner).toBeVisible()
  await banner.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByText('Sesión vencida, volvé a iniciar sesión')).toBeVisible()
})

test('subcategorías: se eligen al cargar el gasto y Análisis las desglosa', async ({ page }) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: 'Nueva transacción' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Monto').fill('12345')
  await form.getByLabel('Descripción').fill('Changuito del mes')
  await form.getByRole('radiogroup', { name: 'Categoría' }).getByRole('radio', { name: 'Alimentación' }).click()
  const subs = form.getByRole('radiogroup', { name: 'Subcategoría (opcional)' })
  await subs.getByRole('radio', { name: 'Supermercado' }).click()
  await expect(subs.getByRole('radio', { name: 'Supermercado' })).toHaveAttribute('aria-checked', 'true')
  // Al cambiar de categoría aparecen las subcategorías de la nueva, sin ninguna elegida
  await form.getByRole('radiogroup', { name: 'Categoría' }).getByRole('radio', { name: 'Transporte' }).click()
  await expect(subs.getByRole('radio', { name: 'Combustible' })).toHaveAttribute('aria-checked', 'false')
  await form.getByRole('radiogroup', { name: 'Categoría' }).getByRole('radio', { name: 'Alimentación' }).click()
  await subs.getByRole('radio', { name: 'Supermercado' }).click()
  await form.getByRole('button', { name: 'Registrar' }).click()

  await nav(page, 'Análisis').click()
  await page.getByRole('button', { name: /^Ver los gastos de Alimentación/ }).click()
  const detail = page.getByRole('dialog', { name: /Alimentación/ })
  const bySub = detail.getByRole('list', { name: 'Por subcategoría' })
  await bySub.getByRole('button', { name: /Supermercado/ }).click()
  await expect(bySub.getByRole('button', { name: /Supermercado/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(detail.getByText('Changuito del mes')).toBeVisible()
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map(v => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([])
})

test('dividir gastos: calcula quién le paga a quién y arma el mensaje de WhatsApp', async ({ page }) => {
  await page.goto('/transactions')
  await page.getByRole('button', { name: /Dividir gastos con amigos/ }).click()
  await page.getByRole('button', { name: 'Nueva: Dividir gastos' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nueva división' })
  await dialog.getByLabel('Nombre', { exact: true }).fill('Asado del sábado')
  for (const name of ['Ana', 'Bruno']) {
    await dialog.getByLabel('Nombre de la persona').fill(name)
    await dialog.getByRole('button', { name: 'Agregar', exact: true }).click()
  }
  await dialog.getByLabel('Qué se compró').fill('Carne')
  await dialog.getByLabel('Monto').fill('30000')
  await dialog.getByRole('button', { name: '+ Agregar gasto' }).click()

  const result = dialog.getByRole('region', { name: 'Resultado' })
  await expect(result.getByText('Le deben $20.000')).toBeVisible()
  await expect(result.getByText('Debe $10.000')).toHaveCount(2)
  const share = dialog.getByRole('link', { name: 'Compartir por WhatsApp' })
  const href = decodeURIComponent((await share.getAttribute('href'))!)
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/)
  expect(href).toContain('Ana le paga $10.000 a Yo')
  expect(href).toContain('Bruno le paga $10.000 a Yo')
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map(v => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([])

  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: /^Asado del sábado/ })).toBeVisible()
})

test('saldo negativo: se muestra con signo menos y la transferencia avisa', async ({ page }) => {
  await page.goto('/wallets?demo=1')
  await page.getByRole('button', { name: 'Transferir entre cuentas' }).click()
  const dialog = page.getByRole('dialog', { name: 'Transferir entre cuentas' })
  await dialog.getByLabel('Desde').selectOption({ label: '💵 Efectivo' })
  await dialog.getByLabel('Monto').fill('10000000')
  await expect(dialog.getByText(/Supera el saldo: Efectivo va a quedar en -\$/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Confirmar transferencia' }).click()
  await expect(dialog).toBeHidden()
  const efectivo = page.getByRole('button', { name: /^Efectivo/ }).first()
  await expect(efectivo).toContainText(/-\$9\.\d{3}\.\d{3},\d{2}/)
})

test('sin conexión: avisa y la app sigue funcionando', async ({ page, context }) => {
  await page.goto('/?demo=1')
  await expect(page.getByText('Estás viendo datos de ejemplo')).toBeVisible()
  // Las pantallas se descargan al abrirlas: hay que esperar a que el service
  // worker termine de cachearlas y controle la página antes de cortar la red
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(page.getByText('Estás viendo datos de ejemplo')).toBeVisible()
  await context.setOffline(true)
  await expect(page.getByRole('status').getByText(/Sin conexión/)).toBeVisible()
  await nav(page, 'Cuentas').click()
  await expect(page.getByText('Préstamo personal Banco Nación')).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByText(/Sin conexión/)).toBeHidden()
})

test('IA: sugiere la categoría y resume el mes con la sesión iniciada', async ({ page }) => {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/config') return route.fulfill({ json: { aiEnabled: true, googleClientId: null } })
    if (path === '/api/ai/categorize') return route.fulfill({ json: { category: 'transport', subcategory: 'fuel' } })
    if (path === '/api/ai/month-summary') return route.fulfill({ json: { summary: 'Gastaste menos que el mes pasado.', tips: ['Poné un tope de $100.000 a Comida.', 'Separá el 10% apenas cobres.'] } })
    return route.fulfill({ json: { cursor: 0, changes: [] } })
  })
  await midMonth(page)
  // La demo solo carga sin sesión: primero los datos, después la sesión
  await page.goto('/?demo=1')
  await expect(page.getByText('Estás viendo datos de ejemplo')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('flujo.session', JSON.stringify({ token: 't', user: { id: 'u', email: 'a@b.c', emailVerified: true } })))
  await page.goto('/')

  await page.getByRole('button', { name: 'Nueva transacción' }).click()
  const dialog = page.getByRole('dialog')
  const suggest = dialog.getByRole('button', { name: 'Sugerir con IA' })
  await expect(suggest).toBeDisabled()
  await dialog.getByLabel('Descripción').fill('Nafta YPF')
  await suggest.click()
  await expect(dialog.locator('[class*="catBtnSelected"]')).toContainText('Transporte')
  await expect(dialog.getByRole('radiogroup', { name: 'Subcategoría (opcional)' }).getByRole('radio', { name: 'Combustible' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')

  await nav(page, 'Análisis').click()
  await page.getByRole('button', { name: 'Generar resumen y consejos' }).click()
  await expect(page.getByText('Gastaste menos que el mes pasado.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Consejos para el mes que viene' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Separá el 10% apenas cobres.' })).toBeVisible()
})

test('teclado: se puede navegar y abrir una tarjeta sin mouse', async ({ page }) => {
  await page.goto('/wallets?demo=1')
  await expect(page.getByText('Visa Galicia')).toBeVisible()
  const card = page.getByRole('button', { name: /Visa Galicia/ }).first()
  await card.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(card).toBeFocused() // el foco vuelve a donde estaba
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`accesibilidad (axe, tema ${colorScheme === 'light' ? 'claro' : 'oscuro'}): sin violaciones`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/?demo=1')
    await expect(page.getByText('Estás viendo datos de ejemplo')).toBeVisible()
    for (const name of ['Inicio', 'Cuentas', 'Movimientos', 'Análisis', 'Config']) {
      await nav(page, name).click()
      await page.waitForTimeout(800) // animación de entrada escalonada
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect(violations.map(v => `${name}: ${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([])
    }
  })
}
