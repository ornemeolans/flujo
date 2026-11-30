import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '@/store'
import { useAuth } from '@/store/auth'
import { Section, Empty, Modal, Input, Button, Select, pressable } from '@/components/ui'
import { formatDate, today } from '@/utils'
import { nanoid } from '@/utils/nanoid'
import { computeSplit, groupMessage, personMessage, whatsappLink, money } from '@/split'
import styles from './Split.module.css'

const newPerson = name => ({ id: nanoid(), name })

export default function SplitPage() {
  const navigate = useNavigate()
  const { splits } = useStore()
  const [editing, setEditing] = useState(null) // split | {} nuevo
  const sorted = [...splits].sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))

  return (
    <div className="animate-fadeUp">
      <button type="button" className={styles.back} onClick={() => navigate('/transactions')}>‹ Movimientos</button>
      <Section title="Dividir gastos" action="+ Nueva" onAction={() => setEditing({})}>
        <p className={styles.intro}>Cargá lo que gastó cada uno y entre quiénes se divide. Flujo calcula quién le paga a quién y lo compartís por WhatsApp.</p>
        {sorted.length === 0
          ? <Empty icon="👥" text="Todavía no dividiste ningún gasto" action="+ Dividir un gasto" onAction={() => setEditing({})} />
          : (
            <div className={styles.list}>
              {sorted.map(s => {
                const { total } = computeSplit(s)
                return (
                  <div key={s.id} className={styles.row} {...pressable(() => setEditing(s), `${s.name}, ${money(total)}`)}>
                    <div className={styles.rowIcon} aria-hidden="true">🧾</div>
                    <div className={styles.rowInfo}>
                      <div className={styles.rowName}>{s.name}</div>
                      <div className={styles.rowSub}>{formatDate(s.date)} · {s.people.length} personas · {s.expenses.length} gastos</div>
                    </div>
                    <div className={styles.rowTotal}>{money(total)}</div>
                  </div>
                )
              })}
            </div>
          )}
      </Section>
      {editing && <SplitEditor initial={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </div>
  )
}

function SplitEditor({ initial, onClose }) {
  const { saveSplit, deleteSplit } = useStore()
  // Con sesión iniciada, tu nombre: en el mensaje "Ana le paga a Orne" se entiende mejor que "a Yo"
  const myName = useAuth(s => s.user?.name?.trim().split(/\s+/)[0]) || 'Yo'
  const [split, setSplit] = useState(() => initial ?? { name: '', date: today(), people: [newPerson(myName)], expenses: [] })
  const [personName, setPersonName] = useState('')
  const [draft, setDraft] = useState({ desc: '', amount: '', paidBy: '', among: null }) // among null = todos
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const result = useMemo(() => computeSplit(split), [split])
  const nameOf = id => split.people.find(p => p.id === id)?.name ?? '—'
  const update = patch => setSplit(s => ({ ...s, ...patch }))
  const draftAmong = draft.among ?? split.people.map(p => p.id)

  function addPerson(e) {
    e?.preventDefault()
    const name = personName.trim()
    if (!name) return
    if (split.people.some(p => p.name.toLowerCase() === name.toLowerCase())) return setError(`${name} ya está en la lista.`)
    setError(null)
    update({ people: [...split.people, newPerson(name)] })
    setPersonName('')
  }

  function removePerson(id) {
    if (split.expenses.some(e => e.paidBy === id)) return setError(`${nameOf(id)} pagó un gasto: borrá ese gasto antes de sacarla.`)
    setError(null)
    update({
      people: split.people.filter(p => p.id !== id),
      // Deja de participar en los gastos donde estaba incluida
      expenses: split.expenses.map(e => ({ ...e, among: e.among.filter(x => x !== id) })),
    })
    setDraft(d => ({ ...d, paidBy: d.paidBy === id ? '' : d.paidBy, among: d.among?.filter(x => x !== id) ?? null }))
  }

  function toggleAmong(id) {
    setDraft(d => {
      const current = d.among ?? split.people.map(p => p.id)
      return { ...d, among: current.includes(id) ? current.filter(x => x !== id) : [...current, id] }
    })
  }

  function addExpense(e) {
    e?.preventDefault()
    const amount = Number(draft.amount)
    const paidBy = draft.paidBy || split.people[0]?.id
    if (!draft.desc.trim()) return setError('Escribí qué se compró.')
    if (!(amount > 0)) return setError('Ingresá un monto válido.')
    if (!draftAmong.length) return setError('Elegí entre quiénes se divide.')
    setError(null)
    // Conserva el orden de la lista de personas: el resto de centavos va siempre a las mismas
    const among = split.people.map(p => p.id).filter(id => draftAmong.includes(id))
    update({ expenses: [...split.expenses, { id: nanoid(), desc: draft.desc.trim(), amount, paidBy, among }] })
    setDraft({ desc: '', amount: '', paidBy, among: null })
  }

  async function save() {
    if (!split.name.trim()) return setError('Ponele un nombre, por ejemplo "Asado del sábado".')
    if (split.people.length < 2) return setError('Agregá al menos a una persona más.')
    setSaving(true)
    await saveSplit({ ...split, name: split.name.trim() })
    setSaving(false)
    onClose()
  }

  async function remove() {
    if (!confirm(`¿Eliminar "${split.name}"?`)) return
    await deleteSplit(initial.id)
    onClose()
  }

  return (
    <Modal title={initial ? 'Editar división' : 'Nueva división'} onClose={onClose} size="tall">
      <div className={styles.twoCols}>
        <Input label="Nombre" placeholder="Ej: Asado del sábado" value={split.name} onChange={e => update({ name: e.target.value })} />
        <Input label="Fecha" type="date" value={split.date} onChange={e => update({ date: e.target.value })} />
      </div>

      <h3 className={styles.subTitle}>Personas</h3>
      <ul className={styles.chips}>
        {split.people.map(p => (
          <li key={p.id} className={styles.chip}>
            {p.name}
            {split.people.length > 1 && (
              <button type="button" className={styles.chipRemove} onClick={() => removePerson(p.id)} aria-label={`Sacar a ${p.name}`}>×</button>
            )}
          </li>
        ))}
      </ul>
      <form className={styles.addRow} onSubmit={addPerson}>
        <input className={styles.field} placeholder="Nombre" aria-label="Nombre de la persona" value={personName} onChange={e => setPersonName(e.target.value)} />
        <Button variant="ghost" size="md" type="submit" disabled={!personName.trim()}>Agregar</Button>
      </form>

      <h3 className={styles.subTitle}>Gastos</h3>
      {split.expenses.length > 0 && (
        <ul className={styles.expenses}>
          {split.expenses.map(e => (
            <li key={e.id} className={styles.expense}>
              <div className={styles.expenseInfo}>
                <span className={styles.expenseDesc}>{e.desc}</span>
                <span className={styles.expenseSub}>
                  Pagó {nameOf(e.paidBy)} · {e.among.length === split.people.length ? 'entre todos' : `entre ${e.among.map(nameOf).join(', ')}`}
                </span>
              </div>
              <span className={styles.expenseAmount}>{money(e.amount)}</span>
              <button type="button" className={styles.chipRemove} onClick={() => update({ expenses: split.expenses.filter(x => x.id !== e.id) })} aria-label={`Borrar ${e.desc}`}>×</button>
            </li>
          ))}
        </ul>
      )}
      <form className={styles.expenseForm} onSubmit={addExpense}>
        <div className={styles.twoCols}>
          <Input label="Qué se compró" placeholder="Ej: Carne" value={draft.desc} onChange={e => setDraft(d => ({ ...d, desc: e.target.value }))} />
          <Input label="Monto" type="number" inputMode="decimal" prefix="$" placeholder="0" value={draft.amount} onChange={e => setDraft(d => ({ ...d, amount: e.target.value }))} />
        </div>
        <Select label="Lo pagó" value={draft.paidBy || split.people[0]?.id} onChange={e => setDraft(d => ({ ...d, paidBy: e.target.value }))}>
          {split.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <span className={styles.label} id="among-label">Se divide entre</span>
        <div className={styles.toggles} role="group" aria-labelledby="among-label">
          {split.people.map(p => (
            <button key={p.id} type="button" aria-pressed={draftAmong.includes(p.id)} className={styles.toggle} onClick={() => toggleAmong(p.id)}>
              {draftAmong.includes(p.id) ? '✓ ' : ''}{p.name}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="md" type="submit">+ Agregar gasto</Button>
      </form>

      {error && <p className={styles.error} role="alert">{error}</p>}

      {result.total > 0 && (
        <section className={styles.result} aria-label="Resultado">
          <h3 className={styles.subTitle}>Cómo queda · total {money(result.total)}</h3>
          <ul className={styles.balances}>
            {result.people.map(p => (
              <li key={p.id} className={styles.balance}>
                <span className={styles.balanceName}>{p.name}</span>
                <span className={styles.balanceSub}>Puso {money(p.paid)} · le toca {money(p.share)}</span>
                <span className={p.balance > 0 ? styles.plus : p.balance < 0 ? styles.minus : styles.even}>
                  {p.balance > 0 ? `Le deben ${money(p.balance)}` : p.balance < 0 ? `Debe ${money(-p.balance)}` : 'A mano'}
                </span>
                <a className={styles.waSmall} href={whatsappLink(personMessage(split, p.id, result))} target="_blank" rel="noopener noreferrer" aria-label={`Enviar su parte a ${p.name} por WhatsApp`}>
                  Enviar
                </a>
              </li>
            ))}
          </ul>
          <h4 className={styles.subTitle}>Para quedar a mano</h4>
          {result.transfers.length
            ? (
              <ul className={styles.transfers}>
                {result.transfers.map((t, i) => (
                  <li key={i}><strong>{nameOf(t.from)}</strong> le paga <strong>{money(t.amount)}</strong> a <strong>{nameOf(t.to)}</strong></li>
                ))}
              </ul>
            )
            : <p className={styles.muted}>Están todos a mano.</p>}
          <a className={styles.waButton} href={whatsappLink(groupMessage(split, result))} target="_blank" rel="noopener noreferrer">
            Compartir por WhatsApp
          </a>
        </section>
      )}

      <div className={styles.actions}>
        {initial && <Button variant="danger" size="sm" onClick={remove}>Eliminar</Button>}
        <Button variant="primary" size="lg" onClick={save} disabled={saving} className={styles.saveBtn}>
          {saving ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </Modal>
  )
}
