import { useMemo, useState } from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { useStore, selectors } from '@/store'
import { MONTHS, MONTHS_SHORT, getCat, txSubcategory, fmt, fmt2 } from '@/utils'
import { Button, Card, Section, Modal } from '@/components/ui'
import { useAiAvailable, aiRequest } from '@/sync/useAi'
import TxItem from '@/components/TxItem'
import TxModal from '@/components/modals/TxModal'
import styles from './Analytics.module.css'

/** Gastos del mes de una categoría; tocar uno lo abre para editarlo */
function CategoryDetail({ category, month, year, onClose }) {
  const { transactions, wallets, cards } = useStore()
  const [editTx, setEditTx] = useState(null)
  const cat = getCat(category)
  const [sub, setSub] = useState(null) // filtro: id de subcategoría, 'none' o null = todas
  const all = selectors.expensesOfCategory(transactions, month, year, category)
  const total = all.reduce((s, t) => s + t.amount, 0)
  const subOf = tx => txSubcategory(tx)?.id ?? 'none'
  // Cuánto se gastó en cada subcategoría (las vacías no se muestran)
  const bySub = [...(cat.subs ?? []), { id: 'none', label: 'Sin subcategoría' }]
    .map(s => ({ ...s, amount: all.filter(t => subOf(t) === s.id).reduce((a, t) => a + t.amount, 0) }))
    .filter(s => s.amount > 0)
    .sort((a, b) => (a.id === 'none') - (b.id === 'none') || b.amount - a.amount)
  const items = sub ? all.filter(t => subOf(t) === sub) : all

  if (editTx) return <TxModal initial={editTx} onClose={() => setEditTx(null)} />

  return (
    <Modal title={`${cat.icon} ${cat.label}`} onClose={onClose} size="tall">
      <p className={styles.detailTotal}>
        {all.length} {all.length === 1 ? 'gasto' : 'gastos'} en {MONTHS[month].toLowerCase()} · <strong>{fmt2(total)}</strong>
      </p>
      {/* Si todo está "Sin subcategoría", el desglose no agrega nada */}
      {bySub.length > 0 && !(bySub.length === 1 && bySub[0].id === 'none') && (
        <ul className={styles.subList} aria-label="Por subcategoría">
          {bySub.map(s => (
            <li key={s.id}>
              <button
                type="button"
                className={`${styles.subRow} ${sub === s.id ? styles.subRowActive : ''}`}
                aria-pressed={sub === s.id}
                onClick={() => setSub(sub === s.id ? null : s.id)}
              >
                <span className={styles.subName}>{s.label}</span>
                <span className={styles.subPct}>{Math.round((s.amount / total) * 100)}%</span>
                <span className={styles.subAmt}>{fmt2(s.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.length === 0
        ? <p className={styles.aiHint}>No hay gastos de esta categoría en el mes.</p>
        : items.map(tx => <TxItem key={tx.id} tx={tx} wallets={wallets} cards={cards} onClick={setEditTx} />)}
    </Modal>
  )
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

const COLORS = ['#178C9E','#A3296B','#C2A878','#2BB0C4','#D2559A','#3A6E8F','#7D5BA6','#C7754F','#4F9A7A','#B08D4F','#2E9E8A','#7F9496']

function MonthSummary({ month, year, income, expense, previousExpense, byCategory }) {
  const aiAvailable = useAiAvailable()
  const [result, setResult] = useState(null) // { key, summary, tips }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  if (!aiAvailable) return null

  // Si cambian el mes o los datos, el resumen anterior deja de valer
  const payload = {
    month: `${MONTHS[month]} ${year}`,
    income, expense, previousExpense,
    categories: byCategory.map(({ category, amount }) => ({ label: getCat(category).label, amount })),
  }
  const key = JSON.stringify(payload)
  const current = result?.key === key ? result : null
  const summary = current?.summary ?? null
  const tips = current?.tips ?? []

  async function generate() {
    setLoading(true)
    setError(null)
    try {
      const { summary, tips = [] } = await aiRequest('/ai/month-summary', payload)
      setResult({ key, summary, tips })
    } catch (e) {
      setError(e.message)
    }
    setLoading(false)
  }

  return (
    <Section title="Resumen del mes">
      <Card>
        {summary
          ? <p className={styles.aiSummary}>{summary}</p>
          : <p className={styles.aiHint}>Genera con IA un resumen del mes y consejos para mejorar tus finanzas. Envía a Gemini, de Google, los totales y las categorías del mes, sin las descripciones de tus movimientos.</p>}
        {tips.length > 0 && (
          <>
            <h3 className={styles.tipsTitle}>Consejos para el mes que viene</h3>
            <ul className={styles.tips}>
              {tips.map((tip, i) => <li key={i}>{tip}</li>)}
            </ul>
            <p className={styles.tipsNote}>Sugerencias generales escritas por IA a partir de tus totales. No son asesoramiento financiero profesional.</p>
          </>
        )}
        {error && <p className={styles.aiError} role="alert">{error}</p>}
        {!summary && (
          <Button variant="ghost" size="md" onClick={generate} disabled={loading}>
            {loading ? 'Escribiendo…' : 'Generar resumen y consejos'}
          </Button>
        )}
      </Card>
    </Section>
  )
}

export default function Analytics() {
  const { transactions, wallets, cards, currentMonth, currentYear } = useStore()
  const [openCategory, setOpenCategory] = useState(null)

  const monthTx = useMemo(
    () => selectors.monthTransactions(transactions, currentMonth, currentYear),
    [transactions, currentMonth, currentYear]
  )

  const { income, expense } = useMemo(
    () => selectors.monthTotals(transactions, currentMonth, currentYear),
    [transactions, currentMonth, currentYear]
  )

  const byCategory = useMemo(
    () => selectors.expensesByCategory(transactions, currentMonth, currentYear),
    [transactions, currentMonth, currentYear]
  )

  const pieData = byCategory.map(({ category, amount }) => ({
    name: getCat(category).label,
    value: amount,
    icon: getCat(category).icon,
  }))

  // Last 6 months bar
  const last6 = useMemo(() => {
    return Array.from({ length: 6 }, (_, i) => {
      let m = currentMonth - (5 - i)
      let y = currentYear
      while (m < 0) { m += 12; y-- }
      const { expense } = selectors.monthTotals(transactions, m, y)
      return { label: MONTHS_SHORT[m], value: expense }
    })
  }, [transactions, currentMonth, currentYear])

  const maxBar = Math.max(...last6.map(d => d.value), 1)

  return (
    <div className="animate-fadeUp">
      {/* Month summary */}
      <div className={styles.summary}>
        <div className={styles.summaryItem}>
          <div className={styles.summaryLabel}>Ingresos</div>
          <div className={styles.summaryVal} style={{ color: 'var(--accent)' }}>{fmt2(income)}</div>
        </div>
        <div className={styles.summaryDivider} />
        <div className={styles.summaryItem}>
          <div className={styles.summaryLabel}>Egresos</div>
          <div className={styles.summaryVal} style={{ color: 'var(--red)' }}>{fmt2(expense)}</div>
        </div>
        <div className={styles.summaryDivider} />
        <div className={styles.summaryItem}>
          <div className={styles.summaryLabel}>Balance</div>
          <div className={styles.summaryVal} style={{ color: income - expense >= 0 ? 'var(--accent)' : 'var(--red)' }}>
            {fmt2(income - expense)}
          </div>
        </div>
      </div>

      {byCategory.length > 0 && (
        <MonthSummary
          month={currentMonth}
          year={currentYear}
          income={income}
          expense={expense}
          previousExpense={last6[4].value}
          byCategory={byCategory}
        />
      )}

      {/* Donut chart */}
      {byCategory.length > 0 && (
        <Section title="Egresos por categoría">
          <Card>
            <div className={styles.donutWrap}>
              {/* Decorativo: el desglose de abajo tiene los mismos datos como texto */}
              <div aria-hidden="true">
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%" cy="50%"
                    innerRadius={72} outerRadius={96}
                    paddingAngle={3}
                    cornerRadius={4}
                    stroke="none"
                    isAnimationActive={!reducedMotion}
                    rootTabIndex={-1}
                    dataKey="value"
                  >
                    {pieData.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: 'var(--surface)', border: 'none', boxShadow: 'var(--shadow)', borderRadius: 12, fontFamily: 'var(--font-num)', fontSize: 12 }}
                    formatter={v => [`$${v.toLocaleString('es-AR')}`, '']}
                  />
                </PieChart>
              </ResponsiveContainer>
              </div>
              <div className={styles.donutCenter}>
                <div className={styles.donutTotal}>{fmt(expense)}</div>
                <div className={styles.donutLabel}>total</div>
              </div>
            </div>

            {/* Category breakdown */}
            <div className={styles.breakdown}>
              {byCategory.map(({ category, amount }, i) => {
                const cat  = getCat(category)
                const pct  = expense > 0 ? (amount / expense) * 100 : 0
                return (
                  <button
                    type="button"
                    key={category}
                    className={styles.breakRow}
                    onClick={() => setOpenCategory(category)}
                    aria-label={`Ver los gastos de ${cat.label}: ${fmt(amount)}, ${pct.toFixed(0)}%`}
                  >
                    <div className={styles.breakIcon} aria-hidden="true">{cat.icon}</div>
                    <div className={styles.breakBar}>
                      <div className={styles.breakMeta}>
                        <span>{cat.label}</span>
                        <span className={styles.breakAmt}>{fmt(amount)}</span>
                      </div>
                      <div className={styles.track}>
                        <div
                          className={styles.fill}
                          style={{ width: `${pct}%`, background: COLORS[i % COLORS.length] }}
                        />
                      </div>
                    </div>
                    <div className={styles.breakPct}>{pct.toFixed(0)}%</div>
                  </button>
                )
              })}
            </div>
            <p className={styles.breakHint}>Tocá una categoría para ver sus gastos.</p>
          </Card>
        </Section>
      )}
      {openCategory && (
        <CategoryDetail category={openCategory} month={currentMonth} year={currentYear} onClose={() => setOpenCategory(null)} />
      )}

      {/* Last 6 months bar */}
      <Section title="Egresos, últimos 6 meses">
        <Card>
          <div className={styles.bars}>
            {last6.map((d, i) => (
              <div key={i} className={styles.barCol}>
                <div className={styles.barTrack}>
                  <div
                    className={`${styles.barFill} ${i === last6.length - 1 ? styles.barCurrent : ''}`}
                    style={{ height: `${(d.value / maxBar) * 100}%` }}
                  />
                </div>
                <div className={styles.barLabel}>{d.label}</div>
                {d.value > 0 && (
                  <div className={styles.barVal}>{fmt(d.value)}</div>
                )}
              </div>
            ))}
          </div>
        </Card>
      </Section>
    </div>
  )
}
