import { useState, useEffect } from 'react'
import { useStore } from '@/store'
import { Modal, Input, Select, Switch, Button, ColorGrid, IconGrid } from '@/components/ui'
import { WALLET_TYPES, WALLET_ICONS, PALETTE, fmt2, formatDate, today } from '@/utils'
import { RATE_SOURCES, rateSource, suggestSource, fetchFixedTermBanks } from '@/rates'
import { fixedTermMaturity, fixedTermCapital, fixedTermInterest } from '@/fixedTerm'
import ReconcileModal from './ReconcileModal'
import styles from './WalletModal.module.css'

const DEFAULT = {
  name: '', type: 'cash', initialBalance: '',
  icon: '💵', color: '#178C9E',
  tnaEnabled: false, tna: '',
}

const SAVINGS_DEFAULT = { ...DEFAULT, type: 'savings', icon: '💰', color: '#4F9A7A' }

export default function WalletModal({ onClose, initial = null, savings = false, preset = null }) {
  const { saveWallet, deleteWallet, refreshAutoRates, transactions } = useStore()
  const isEdit = !!initial
  const [form, setForm] = useState(() => {
    if (initial) return { ...initial, initialBalance: String(initial.initialBalance ?? 0), tna: String(initial.tna ?? '') }
    const base = preset ? { ...DEFAULT, ...preset } : savings ? SAVINGS_DEFAULT : DEFAULT
    // Una billetera nueva con una fuente conocida (Mercado Pago, Ualá…) propone la TNA automática
    const source = base.entityName && suggestSource(base)
    return source ? { ...base, tnaAuto: source.id } : base
  })
  // Rendimiento: ninguno, diario (TNA) o plazo fijo (todo al vencer)
  const [mode, setMode] = useState(() => (initial?.fixedTerm ? 'fixed' : (initial ?? preset)?.tnaEnabled ? 'daily' : 'none'))
  const [term, setTerm] = useState(() => {
    const ft = initial?.fixedTerm
    return ft
      ? { ...ft, days: String(ft.days), tna: String(ft.tna), entity: ft.entity ?? '', bankName: ft.bankName ?? '' }
      : { start: today(), days: '30', tna: '', entity: '', bankName: '', autoRenew: false }
  })
  const [banks, setBanks] = useState(null) // null = todavía no se pidió
  const [saving, setSaving] = useState(false)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const setT = (k, v) => setTerm(t => ({ ...t, [k]: v }))
  const isSavings = form.type === 'savings'

  // La lista de bancos con su tasa de plazo fijo se pide solo si hace falta
  useEffect(() => {
    if (mode === 'fixed' && banks === null) fetchFixedTermBanks().then(setBanks)
  }, [mode, banks])

  function chooseBank(entity) {
    const bank = banks?.find(b => b.entity === entity)
    setTerm(t => ({ ...t, entity, bankName: bank?.name ?? '', tna: bank ? String(bank.tna) : t.tna }))
  }

  const monthlyYield = mode === 'daily' && form.tna && form.initialBalance
    ? Number(form.initialBalance) * (Number(form.tna) / 100 / 12)
    : null

  // Plazo fijo: vencimiento e interés con el capital del día de inicio
  const termValues = { ...term, days: Number(term.days) || 0, tna: Number(term.tna) || 0 }
  const termReady = mode === 'fixed' && !!term.start && termValues.days > 0 && termValues.tna > 0
  const capital = isEdit
    ? fixedTermCapital({ ...initial, initialBalance: Number(form.initialBalance) || 0 }, transactions, term.start)
    : Number(form.initialBalance) || 0
  const maturity = termReady ? fixedTermMaturity(termValues) : null
  const matured = !!maturity && maturity <= today() && !term.autoRenew

  function renew() {
    const bank = banks?.find(b => b.entity === term.entity)
    setTerm(t => ({ ...t, start: maturity, tna: bank ? String(bank.tna) : t.tna }))
  }

  const autoSource = rateSource(form.tnaAuto)
  const [reconciling, setReconciling] = useState(false)
  const canReconcile = isEdit && (initial.tnaAuto === 'mercado-fondo' || suggestSource(initial)?.id === 'mercado-fondo')

  async function handleSave() {
    if (!form.name.trim()) return alert('Ingresá un nombre')
    if (mode === 'fixed' && !termReady) return alert('Completá la fecha, el plazo y la TNA del plazo fijo')
    setSaving(true)
    await saveWallet({
      ...form,
      id: initial?.id,
      initialBalance: Number(form.initialBalance) || 0,
      tnaEnabled: mode === 'daily',
      tna: mode === 'daily' ? Number(form.tna) || 0 : 0,
      tnaAuto: mode === 'daily' && form.tnaAuto ? form.tnaAuto : undefined,
      fixedTerm: mode === 'fixed'
        ? { start: term.start, days: termValues.days, tna: termValues.tna, entity: term.entity || undefined, bankName: term.bankName || undefined, autoRenew: !!term.autoRenew }
        : undefined,
    })
    // Con la TNA automática, la tasa del día se aplica al guardar (si hay conexión)
    if (mode === 'daily' && form.tnaAuto) await refreshAutoRates()
    setSaving(false)
    onClose()
  }

  if (reconciling) return <ReconcileModal account={initial} onClose={onClose} />

  async function handleDelete() {
    if (!confirm(`¿Eliminar "${form.name}"? Se borrarán también sus transacciones.`)) return
    await deleteWallet(initial.id)
    onClose()
  }

  return (
    <Modal title={`${isEdit ? 'Editar' : 'Nueva'} ${isSavings ? 'cuenta de ahorro' : 'billetera'}`} onClose={onClose}>
      {form.entityName && <p className={styles.entity}>🏛️ {form.entityName} · según el BCRA</p>}
      <Input
        label="Nombre"
        placeholder={isSavings ? 'Ej: Fondo de emergencia' : 'Ej: Mercado Pago'}
        value={form.name}
        onChange={e => set('name', e.target.value)}
      />

      <Select
        label="Tipo"
        value={form.type}
        onChange={e => set('type', e.target.value)}
        hint={isSavings ? 'Va a la sección Ahorros y no suma a tu saldo disponible' : undefined}
      >
        {WALLET_TYPES.map(t => (
          <option key={t.id} value={t.id}>{t.icon} {t.label}</option>
        ))}
      </Select>

      <Input
        label="Saldo Inicial"
        type="number"
        inputMode="decimal"
        placeholder="0"
        prefix="$"
        value={form.initialBalance}
        onChange={e => set('initialBalance', e.target.value)}
      />

      <div className={styles.formGroup}>
        <label className={styles.label}>Ícono</label>
        <IconGrid icons={WALLET_ICONS} selected={form.icon} onSelect={v => set('icon', v)} />
      </div>

      <div className={styles.formGroup}>
        <label className={styles.label}>Color</label>
        <ColorGrid colors={PALETTE} selected={form.color} onSelect={v => set('color', v)} />
      </div>

      <Select label="Rendimiento" value={mode} onChange={e => setMode(e.target.value)}>
        <option value="none">Sin rendimiento</option>
        <option value="daily">Rinde todos los días (TNA)</option>
        <option value="fixed">Plazo fijo (cobra al vencer)</option>
      </Select>

      {mode === 'daily' && (
        <>
          <Switch
            label="Actualizar la TNA sola"
            checked={!!form.tnaAuto}
            onChange={v => set('tnaAuto', v ? (suggestSource(form)?.id ?? RATE_SOURCES[0].id) : undefined)}
          />
          {form.tnaAuto && (
            <>
              <Select label="De dónde sale la tasa" value={form.tnaAuto} onChange={e => set('tnaAuto', e.target.value)}>
                {RATE_SOURCES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
              <p className={styles.autoHint}>
                {autoSource?.kind === 'fund'
                  ? `La tasa sale cada día hábil del fondo ${autoSource.fund.replace(/ - Clase .*/, '')}, donde invierte la cuenta remunerada.`
                  : 'La tasa sale del rendimiento en pesos que publica el exchange cada día.'}
                {autoSource?.id !== 'mercado-fondo' && ' Comparala con lo que te paga: si no coincide, desactivala y cargá la TNA a mano.'}
                {initial?.tnaAuto && initial.tnaChangedAt && ` Última: ${initial.tna}% desde el ${formatDate(initial.tnaChangedAt)}.`}
              </p>
            </>
          )}
          <Input
            label="TNA (%)"
            type="number"
            inputMode="decimal"
            placeholder="Ej: 120"
            step="0.01"
            value={form.tna}
            disabled={!!form.tnaAuto}
            onChange={e => set('tna', e.target.value)}
            hint={monthlyYield != null ? `Rendimiento est. mensual: +${fmt2(monthlyYield)}` : undefined}
          />
        </>
      )}

      {mode === 'fixed' && (
        <>
          <Select
            label="Banco"
            value={term.entity}
            onChange={e => chooseBank(e.target.value)}
            hint={banks === null ? 'Buscando las tasas del día…' : banks.length ? 'Al elegirlo se completa su TNA a 30 días para clientes (BCRA)' : 'Sin conexión: cargá la TNA a mano'}
          >
            <option value="">{term.bankName && !banks?.some(b => b.entity === term.entity) ? term.bankName : 'Otro / cargar la tasa a mano'}</option>
            {(banks ?? []).map(b => <option key={b.entity} value={b.entity}>{b.name} · {b.tna}%</option>)}
          </Select>
          <div className={styles.twoCols}>
            <Input label="Fecha de inicio" type="date" value={term.start} onChange={e => setT('start', e.target.value)} />
            <Input label="Plazo (días)" type="number" inputMode="numeric" min={30} value={term.days} onChange={e => setT('days', e.target.value)} />
          </div>
          <Input label="TNA del plazo fijo (%)" type="number" inputMode="decimal" step="0.01" placeholder="Ej: 19,25" value={term.tna} onChange={e => setT('tna', e.target.value)} />
          <Switch label="Renovar automáticamente al vencer" checked={!!term.autoRenew} onChange={v => setT('autoRenew', v)} />
          {termReady && (
            <p className={styles.autoHint} role="status">
              {matured
                ? <>Venció el {formatDate(maturity)}: se acreditaron +{fmt2(fixedTermInterest(capital, termValues))} de interés. <button type="button" className={styles.linkBtn} onClick={renew}>Renovar desde el vencimiento</button></>
                : <>Vence el {formatDate(maturity)} · vas a cobrar +{fmt2(fixedTermInterest(capital, termValues))} de interés sobre {fmt2(capital)}.</>}
              {term.autoRenew && ' Al vencer, capital e interés se vuelven a invertir con la tasa del día del banco.'}
            </p>
          )}
        </>
      )}

      {canReconcile && (
        <button type="button" className={styles.reconcile} onClick={() => setReconciling(true)}>
          📄 Conciliar con el reporte de Mercado Pago
        </button>
      )}

      <div className={styles.actions}>
        {isEdit && (
          <Button variant="danger" size="sm" onClick={handleDelete}>Eliminar</Button>
        )}
        <Button variant="primary" size="lg" onClick={handleSave} disabled={saving} className={styles.saveBtn}>
          {saving ? 'Guardando…' : isEdit ? 'Guardar cambios' : isSavings ? 'Crear ahorro' : 'Crear billetera'}
        </Button>
      </div>
    </Modal>
  )
}