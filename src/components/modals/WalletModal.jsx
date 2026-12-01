import { useState, useEffect } from 'react'
import { useStore } from '@/store'
import { Modal, Input, Select, Switch, Button, ColorGrid, IconGrid } from '@/components/ui'
import { WALLET_TYPES, WALLET_ICONS, PALETTE, fmt2, formatDate } from '@/utils'
import styles from './WalletModal.module.css'

const DEFAULT = {
  name: '', type: 'cash', initialBalance: '',
  icon: '💵', color: '#178C9E',
  tnaEnabled: false, tna: '',
}

const SAVINGS_DEFAULT = { ...DEFAULT, type: 'savings', icon: '💰', color: '#4F9A7A' }

export default function WalletModal({ onClose, initial = null, savings = false, preset = null }) {
  const { saveWallet, deleteWallet, refreshAutoRates } = useStore()
  const isEdit = !!initial
  const [form, setForm] = useState(() => {
    if (initial) return { ...initial, initialBalance: String(initial.initialBalance ?? 0), tna: String(initial.tna ?? '') }
    const base = preset ? { ...DEFAULT, ...preset } : savings ? SAVINGS_DEFAULT : DEFAULT
    // Una billetera nueva de Mercado Pago propone la TNA automática
    return /mercado pago/i.test(base.entityName ?? '') ? { ...base, tnaAuto: 'mercado-fondo' } : base
  })
  const [saving, setSaving] = useState(false)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const isSavings = form.type === 'savings'

  const monthlyYield = form.tnaEnabled && form.tna && form.initialBalance
    ? Number(form.initialBalance) * (Number(form.tna) / 100 / 12)
    : null

  async function handleSave() {
    if (!form.name.trim()) return alert('Ingresá un nombre')
    setSaving(true)
    await saveWallet({
      ...form,
      id: initial?.id,
      initialBalance: Number(form.initialBalance) || 0,
      tna: Number(form.tna) || 0,
      tnaAuto: form.tnaEnabled && form.tnaAuto ? 'mercado-fondo' : undefined,
    })
    // Con la TNA automática, la tasa del día se aplica al guardar (si hay conexión)
    if (form.tnaEnabled && form.tnaAuto) await refreshAutoRates()
    setSaving(false)
    onClose()
  }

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

      <Switch
        label="Tiene rendimiento (TNA)"
        checked={form.tnaEnabled}
        onChange={v => set('tnaEnabled', v)}
      />

      {form.tnaEnabled && (
        <>
          <Switch
            label="Actualizar la TNA sola (Mercado Pago)"
            checked={!!form.tnaAuto}
            onChange={v => set('tnaAuto', v ? 'mercado-fondo' : undefined)}
          />
          {form.tnaAuto && (
            <p className={styles.autoHint}>
              Para la cuenta y las reservas de Mercado Pago: la tasa sale cada día hábil de Mercado Fondo, el fondo donde invierte la cuenta.
              {initial?.tnaAuto && initial.tnaChangedAt && ` Última: ${initial.tna}% desde el ${formatDate(initial.tnaChangedAt)}.`}
            </p>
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