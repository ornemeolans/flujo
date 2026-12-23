import { useMemo, useState } from 'react'
import { useStore } from '@/store'
import { Modal, Select, Button } from '@/components/ui'
import { fmt2, formatDate, today } from '@/utils'
import { suggestSource } from '@/rates'
import { parseSettlementReport, planYieldImport, checkMoves } from '@/mpReport'
import styles from './ReconcileModal.module.css'

const isMercadoPago = w => w.tnaAuto === 'mercado-fondo' || suggestSource(w)?.id === 'mercado-fondo'

/**
 * Concilia una billetera (y su reserva) con el reporte de liquidaciones de Mercado Pago:
 * los rendimientos pasan a ser los que pagó MP y se marcan las diferencias de movimientos.
 */
export default function ReconcileModal({ account, onClose }) {
  const { wallets, transactions, saveTransaction, saveTransactions } = useStore()
  const others = wallets.filter(w => w.id !== account.id && !w.fixedTerm)
  const [reserveId, setReserveId] = useState(() => others.find(isMercadoPago)?.id ?? '')
  const [report, setReport] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)

  const reserve = wallets.find(w => w.id === reserveId) ?? null
  const scope = [account, reserve].filter(Boolean)
  const nameOf = id => wallets.find(w => w.id === id)?.name.trim() ?? ''
  const todayStr = today()

  // Se recalcula con cada cambio: después de corregir algo, la lista se achica
  const plan = useMemo(() => report && planYieldImport(report, account, reserve, transactions, todayStr), [report, account, reserve, transactions, todayStr])
  const check = useMemo(() => report && checkMoves(report, scope, transactions, todayStr), [report, transactions, reserveId, todayStr]) // eslint-disable-line react-hooks/exhaustive-deps

  async function readFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setDone(null)
    const parsed = parseSettlementReport(await file.text())
    if (!parsed) {
      setReport(null)
      setError('Ese archivo no parece un reporte de liquidaciones de Mercado Pago (.csv).')
      return
    }
    setError(null)
    setFileName(file.name)
    setReport(parsed)
  }

  async function run(fn, message) {
    setBusy(true)
    await fn()
    setBusy(false)
    if (message) setDone(message)
  }

  const applyYields = () => run(() => saveTransactions(plan.writes), 'Listo: los rendimientos quedaron con los montos que pagó Mercado Pago.')
  const fixDiffs = () => run(() => saveTransactions([
    ...check.dateDiff.map(({ move, tx }) => ({ ...tx, date: move.day })),
    ...check.amountDiff.map(({ move, tx }) => ({ ...tx, amount: Math.abs(move.amount) })),
  ]), 'Listo: fechas y montos corregidos.')
  const addMissing = move => run(() => saveTransaction({
    type: move.amount > 0 ? 'income' : 'expense', amount: Math.abs(move.amount), walletId: account.id,
    category: 'other', date: move.day, desc: `Mercado Pago${move.unit ? ` · ${move.unit}` : ''}`, cuotas: 1, cuotaActual: 1,
  }))

  const diffs = check ? check.dateDiff.length + check.amountDiff.length : 0

  return (
    <Modal title="Conciliar con Mercado Pago" onClose={onClose} size="tall">
      <p className={styles.intro}>
        Subí el reporte de liquidaciones que descargás de Mercado Pago (.csv). Flujo usa los rendimientos que te pagaron de verdad y te muestra qué movimientos no coinciden.
      </p>

      <Select
        label="Reserva (si tenés plata en una reserva de Mercado Pago)"
        value={reserveId}
        onChange={e => setReserveId(e.target.value)}
        hint="El reporte trae dos rendimientos por día: el de la cuenta y el de la reserva"
      >
        <option value="">No tengo reserva</option>
        {others.map(w => <option key={w.id} value={w.id}>{w.icon} {w.name.trim()}</option>)}
      </Select>

      <label className={styles.file}>
        <input type="file" accept=".csv,text/csv" onChange={readFile} className={styles.fileInput} />
        <span className={styles.fileBtn}>{fileName ? 'Elegir otro archivo' : 'Elegir el reporte (.csv)'}</span>
        {fileName && <span className={styles.fileName}>{fileName}</span>}
      </label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {done && <p className={styles.done} role="status">{done}</p>}

      {plan && (
        <section className={styles.block} aria-label="Rendimientos">
          <h3 className={styles.title}>Rendimientos</h3>
          {plan.totals.length === 0
            ? <p className={styles.muted}>El reporte no tiene rendimientos desde que la billetera está en Flujo.</p>
            : (
              <>
                <ul className={styles.rows}>
                  {plan.totals.map(t => (
                    <li key={t.walletId} className={styles.row}>
                      <span className={styles.rowName}>{nameOf(t.walletId)}</span>
                      <span className={styles.rowSub}>Flujo {fmt2(t.flujo)} → Mercado Pago <strong>{fmt2(t.mp)}</strong></span>
                    </li>
                  ))}
                </ul>
                {plan.writes.length > 0
                  ? (
                    <>
                      <Button variant="primary" size="md" onClick={applyYields} disabled={busy}>Usar los montos de Mercado Pago</Button>
                      <p className={styles.muted}>
                        {plan.payments === 1 ? 'El pago se reparte entre los días que cubre' : `Cada uno de los ${plan.payments} pagos se reparte entre los días que cubre`} y queda fijo: Flujo no lo recalcula.
                      </p>
                    </>
                  )
                  : <p className={styles.ok}>✓ Ya coinciden con lo que pagó Mercado Pago.</p>}
              </>
            )}
          {plan.unassigned.length > 0 && (
            <p className={styles.notice} role="note">
              Mercado Pago pagó {fmt2(plan.unassigned.reduce((s, u) => s + u.amount, 0))} de rendimientos a una reserva que Flujo no tenía esos días
              ({formatDate(plan.unassigned[0].day)}{plan.unassigned.length > 1 ? ` al ${formatDate(plan.unassigned.at(-1).day)}` : ''}). No se cargaron:
              si esa plata está en una billetera, elegila arriba como reserva.
            </p>
          )}
        </section>
      )}

      {check && (
        <section className={styles.block} aria-label="Movimientos">
          <h3 className={styles.title}>Movimientos</h3>
          {check.matched > 0 && <p className={styles.ok}>✓ {check.matched === 1 ? '1 coincide' : `${check.matched} coinciden`}.</p>}

          {diffs > 0 && (
            <>
              <ul className={styles.rows}>
                {check.dateDiff.map(({ move, tx }) => (
                  <li key={tx.id} className={styles.row}>
                    <span className={styles.rowName}>{tx.desc?.trim() || 'Movimiento'} · {fmt2(tx.amount)}</span>
                    <span className={styles.rowSub}>En Flujo el {formatDate(tx.date)}, en Mercado Pago el <strong>{formatDate(move.day)}</strong></span>
                  </li>
                ))}
                {check.amountDiff.map(({ move, tx }) => (
                  <li key={tx.id} className={styles.row}>
                    <span className={styles.rowName}>{tx.desc?.trim() || 'Movimiento'} · {formatDate(tx.date)}</span>
                    <span className={styles.rowSub}>En Flujo {fmt2(tx.amount)}, en Mercado Pago <strong>{fmt2(Math.abs(move.amount))}</strong></span>
                  </li>
                ))}
              </ul>
              <Button variant="primary" size="md" onClick={fixDiffs} disabled={busy}>Corregir {diffs === 1 ? 'la diferencia' : `las ${diffs} diferencias`}</Button>
            </>
          )}

          {check.missing.length > 0 && (
            <>
              <h4 className={styles.subTitle}>En Mercado Pago y no en Flujo</h4>
              <ul className={styles.rows}>
                {check.missing.map(m => (
                  <li key={`${m.id}${m.amount}`} className={styles.rowAction}>
                    <span className={styles.rowInfo}>
                      <span className={styles.rowName}>{m.amount > 0 ? '+' : ''}{fmt2(m.amount)}</span>
                      <span className={styles.rowSub}>{formatDate(m.day)}{m.unit ? ` · ${m.unit}` : ''}</span>
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => addMissing(m)} disabled={busy}>Agregar</Button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {check.extra.length > 0 && (
            <details className={styles.extra}>
              <summary>{check.extra.length} de Flujo no están en el reporte</summary>
              <p className={styles.muted}>Es normal: el reporte no trae las transferencias que enviás ni algunos pagos con transferencia. Revisalos solo si algo no te cierra.</p>
              <ul className={styles.rows}>
                {check.extra.map(t => (
                  <li key={t.id} className={styles.row}>
                    <span className={styles.rowName}>{t.desc?.trim() || 'Movimiento'}</span>
                    <span className={styles.rowSub}>{formatDate(t.date)} · {t.type === 'income' ? '+' : '-'}{fmt2(t.amount)} · {nameOf(t.walletId)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {diffs === 0 && check.missing.length === 0 && <p className={styles.ok}>✓ No hay diferencias para corregir.</p>}
        </section>
      )}
    </Modal>
  )
}
