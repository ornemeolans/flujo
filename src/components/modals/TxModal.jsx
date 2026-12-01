import { useState, useEffect, useMemo } from 'react'
import { useStore, selectors } from '@/store'
import {
  Modal, Input, Select, Switch, Button, TypeToggle,
  Badge
} from '@/components/ui'
import { categoriesFor, normalizeCategory, txSubcategory, PALETTE, WALLET_ICONS, MONTHS_SHORT, today, getCat, fmt2 } from '@/utils'
import { useAiAvailable, aiRequest } from '@/sync/useAi'
import styles from './TxModal.module.css'

const DEFAULT_TX = {
  type: 'expense',
  amount: '',
  desc: '',
  date: today(),
  category: 'food',
  walletId: '',
  cuotas: 1,
  cuotaActual: 1,
}

export default function TxModal({ onClose, initial = null }) {
  const { wallets: allWallets, cards, transactions, saveTransaction, deleteTransaction } = useStore()
  // La cuenta de más saldo primero (la propuesta por defecto); los ahorros al final
  const wallets = useMemo(() => selectors.sortForPayment(allWallets, transactions), [allWallets, transactions])
  const isEdit = !!initial

  // Un movimiento con una categoría anterior se muestra con la que la reemplazó
  const [form, setForm] = useState(initial ? {
    ...initial,
    amount: String(initial.amount),
    category: normalizeCategory(initial.category),
    subcategory: txSubcategory(initial)?.id,
  } : DEFAULT_TX)
  const [cuotasOn, setCuotasOn] = useState((initial?.cuotas ?? 1) > 1)
  const [saving, setSaving] = useState(false)
  const aiAvailable = useAiAvailable()
  const [suggesting, setSuggesting] = useState(false)
  const [suggestError, setSuggestError] = useState(null)

  // Por defecto, la billetera con más saldo (sin billeteras, la primera tarjeta)
  useEffect(() => {
    if (!form.walletId) {
      const first = [...wallets, ...cards][0]
      if (first) setForm(f => ({ ...f, walletId: first.id }))
    }
  }, [wallets, cards])

  const set = (key, val) => setForm(f => ({ ...f, [key]: val }))
  // La subcategoría es de la categoría anterior: al cambiarla se borra
  const setCategory = (category, subcategory) => setForm(f => ({ ...f, category, subcategory }))
  const subs = getCat(form.category).subs ?? []

  // Al pasar de gasto a ingreso (o al revés) la categoría tiene que ser del nuevo tipo
  function changeType(type) {
    setForm(f => {
      const valid = categoriesFor(type).some(c => c.id === f.category) || getCat(f.category).kind === 'system'
      return valid ? { ...f, type } : { ...f, type, category: categoriesFor(type)[0].id, subcategory: undefined }
    })
  }

  // CC billing notice
  const selectedCard = cards.find(c => c.id === form.walletId)
  const ccPeriod = selectedCard && form.type === 'expense' && form.date
    ? selectors.cardPeriod(selectedCard, form.date)
    : null

  const nCuotas = cuotasOn ? Number(form.cuotas) || 1 : 1
  const periodName = p => `${MONTHS_SHORT[p.month]} ${p.year}`
  const lastPeriod = ccPeriod && nCuotas > 1 ? selectors.addMonths(ccPeriod, nCuotas - 1) : null

  // Cuota hint
  const cuotaHint = cuotasOn && form.cuotas > 1
    ? `Cuota ${form.cuotaActual} de ${form.cuotas} — ${fmt2(Number(form.amount) / form.cuotas)} c/u`
    : null

  // Un rendimiento editado con otro monto queda fijo: Flujo deja de recalcularlo
  const isYieldTx = !!initial?.isYield
  const yieldManual = isYieldTx && (form.yieldManual || Number(form.amount) !== initial.amount)

  async function handleSave(extra = {}) {
    if (!form.amount || Number(form.amount) <= 0) return alert('Ingresá un monto válido')
    if (!form.date) return alert('Seleccioná una fecha')
    if (!form.walletId) return alert('Seleccioná un medio de pago')

    setSaving(true)
    await saveTransaction({
      ...form,
      id: initial?.id,
      amount: Number(form.amount),
      subcategory: subs.some(s => s.id === form.subcategory) ? form.subcategory : undefined,
      cuotas: cuotasOn ? Number(form.cuotas) || 1 : 1,
      cuotaActual: cuotasOn ? Number(form.cuotaActual) || 1 : 1,
      ...(isYieldTx && { yieldManual }),
      ...extra,
    })
    setSaving(false)
    onClose()
  }

  async function suggestCategory() {
    setSuggesting(true)
    setSuggestError(null)
    try {
      const { category, subcategory } = await aiRequest('/ai/categorize', { desc: form.desc })
      setCategory(category, subcategory ?? undefined)
    } catch (e) {
      setSuggestError(e.message)
    }
    setSuggesting(false)
  }

  async function handleDelete() {
    if (!confirm(initial.transferPairId ? '¿Eliminar esta transferencia? Se borra de las dos cuentas.' : '¿Eliminar esta transacción?')) return
    await deleteTransaction(initial.id)
    onClose()
  }

  const allPayments = [
    ...wallets.map(w => ({ id: w.id, label: `${w.icon || '💵'} ${w.name}` })),
    ...cards.map(c => ({ id: c.id, label: `${c.icon || '💳'} ${c.name} (TC)` })),
  ]

  return (
    <Modal title={isEdit ? 'Editar Transacción' : 'Nueva Transacción'} onClose={onClose} size="tall">
      <TypeToggle value={form.type} onChange={changeType} />

      {/* Amount */}
      {isYieldTx && (
        <div className={styles.yieldNote} role="note">
          {form.yieldManual
            ? <>Monto corregido a mano: Flujo no lo recalcula. <button type="button" className={styles.yieldReset} onClick={() => handleSave({ yieldManual: false })}>Volver al cálculo de Flujo</button></>
            : 'Rendimiento calculado por Flujo. Si la billetera pagó otro monto, cambialo: Flujo va a respetar el tuyo.'}
        </div>
      )}

      <div className={styles.amountGroup}>
        <label className={styles.amountLabel} htmlFor="tx-amount">Monto</label>
        <div className={styles.amountWrap}>
          <span className={styles.amountPrefix}>$</span>
          <input
            id="tx-amount"
            className={styles.amountInput}
            type="number"
            inputMode="decimal"
            placeholder="0"
            value={form.amount}
            onChange={e => set('amount', e.target.value)}
            
          />
        </div>
      </div>

      <Input
        label="Descripción"
        placeholder="¿En qué?"
        value={form.desc}
        onChange={e => set('desc', e.target.value)}
      />

      <Input
        label="Fecha"
        type="date"
        value={form.date}
        onChange={e => set('date', e.target.value)}
      />

      {/* Category */}
      <div className={styles.formGroup}>
        <div className={styles.catHeader}>
          <label className={styles.label}>Categoría</label>
          {aiAvailable && form.type === 'expense' && (
            <button type="button" className={styles.suggestBtn} onClick={suggestCategory} disabled={suggesting || !form.desc?.trim()}>
              {suggesting ? 'Pensando…' : 'Sugerir con IA'}
            </button>
          )}
        </div>
        <div className={styles.catGrid} role="radiogroup" aria-label="Categoría">
          {categoriesFor(form.type).map(cat => (
            <button
              type="button"
              role="radio"
              aria-checked={form.category === cat.id}
              key={cat.id}
              className={`${styles.catBtn} ${form.category === cat.id ? styles.catBtnSelected : ''}`}
              onClick={() => form.category !== cat.id && setCategory(cat.id)}
            >
              <span className={styles.catIcon} aria-hidden="true">{cat.icon}</span>
              <span className={styles.catLabel}>{cat.label}</span>
            </button>
          ))}
        </div>
        {getCat(form.category).hint && <p className={styles.catHint}>{getCat(form.category).hint}</p>}
        {subs.length > 0 && (
          <div className={styles.subGrid} role="radiogroup" aria-label="Subcategoría (opcional)">
            {subs.map(sub => (
              <button
                type="button"
                role="radio"
                aria-checked={form.subcategory === sub.id}
                key={sub.id}
                className={`${styles.subBtn} ${form.subcategory === sub.id ? styles.subBtnSelected : ''}`}
                onClick={() => set('subcategory', form.subcategory === sub.id ? undefined : sub.id)}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}
        {aiAvailable && form.type === 'expense' && (
          <p className={`${styles.suggestHint} ${suggestError ? styles.suggestError : ''}`} role="status">
            {suggestError ?? 'La sugerencia envía la descripción a Gemini, de Google.'}
          </p>
        )}
      </div>

      {/* Payment method */}
      <Select
        label="Medio de Pago"
        value={form.walletId}
        onChange={e => set('walletId', e.target.value)}
      >
        {allPayments.map(p => (
          <option key={p.id} value={p.id}>{p.label}</option>
        ))}
      </Select>

      {/* CC billing notice */}
      {ccPeriod && (
        <div className={styles.ccNotice}>
          📅 Se imputa al <strong>{ccPeriod.label}</strong>: resumen de{' '}
          <strong>{periodName(ccPeriod)}</strong> (cierra el {ccPeriod.closeDay})
          {lastPeriod && (
            <> · cuotas de {periodName(ccPeriod)} a {periodName(lastPeriod)}</>
          )}
        </div>
      )}

      {/* Cuotas (only for expenses) */}
      {form.type === 'expense' && (
        <div className={styles.cuotasSection}>
          <Switch
            label="Pagar en cuotas"
            checked={cuotasOn}
            onChange={v => { setCuotasOn(v); if (!v) set('cuotas', 1) }}
          />
          {cuotasOn && (
            <Input
              label="Cantidad de cuotas"
              type="number"
              inputMode="numeric"
              placeholder="12"
              min={2} max={60}
              value={form.cuotas}
              onChange={e => set('cuotas', e.target.value)}
              hint={form.cuotas > 1 ? `${fmt2(Number(form.amount) / Number(form.cuotas))} por cuota` : undefined}
            />
          )}
        </div>
      )}

      <div className={styles.actions}>
        {isEdit && (
          <Button variant="danger" size="sm" onClick={handleDelete}>Eliminar</Button>
        )}
        <Button variant="primary" size="lg" onClick={() => handleSave()} disabled={saving} className={styles.saveBtn}>
          {saving ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Registrar'}
        </Button>
      </div>
    </Modal>
  )
}