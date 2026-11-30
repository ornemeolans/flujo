import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, selectors } from '@/store'
import { Section, Card, Empty } from '@/components/ui'
import TxItem from '@/components/TxItem'
import TxModal from '@/components/modals/TxModal'
import styles from './Transactions.module.css'

const ALL = 'all'

export default function Transactions() {
  const navigate = useNavigate()
  const { wallets, cards, transactions, currentMonth, currentYear } = useStore()
  const [filter, setFilter] = useState(ALL)
  const [editTx, setEditTx] = useState(null)

  const monthTx = useMemo(
    () => selectors.monthTransactions(transactions, currentMonth, currentYear),
    [transactions, currentMonth, currentYear]
  )

  const filtered = useMemo(() => {
    let list = monthTx
    if (filter === 'income')  list = list.filter(t => t.type === 'income' && !selectors.isTransfer(t))
    else if (filter === 'expense') list = list.filter(t => t.type === 'expense' && !selectors.isTransfer(t))
    else if (filter === 'transfer') list = list.filter(selectors.isTransfer)
    else if (filter.startsWith('w:')) list = list.filter(t => t.walletId === filter.slice(2))
    else if (filter.startsWith('c:')) list = list.filter(t => t.walletId === filter.slice(2))
    return selectors.sortByRecent(list)
  }, [monthTx, filter])

  const filters = [
    { id: ALL,        label: 'Todos' },
    { id: 'income',   label: '↑ Ingresos' },
    { id: 'expense',  label: '↓ Egresos' },
    { id: 'transfer', label: '↔ Transferencias' },
    ...wallets.map(w => ({ id: `w:${w.id}`, label: `${w.icon || '💵'} ${w.name}` })),
    ...cards.map(c =>   ({ id: `c:${c.id}`, label: `${c.icon || '💳'} ${c.name}` })),
  ]

  return (
    <div className="animate-fadeUp">
      <button type="button" className={styles.splitLink} onClick={() => navigate('/split')}>
        <span aria-hidden="true">👥</span>
        <span className={styles.splitText}>
          <strong>Dividir gastos con amigos</strong>
          <span>Quién puso cuánto y quién le paga a quién</span>
        </span>
        <span className={styles.splitArrow} aria-hidden="true">›</span>
      </button>

      {/* Filter chips */}
      <div className={styles.chips}>
        {filters.map(f => (
          <button
            key={f.id}
            className={`${styles.chip} ${filter === f.id ? styles.chipActive : ''}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <Card>
        {filtered.length === 0
          ? <Empty icon="🔍" text="Sin movimientos para este filtro" />
          : filtered.map(tx => (
            <TxItem
              key={tx.id}
              tx={tx}
              wallets={wallets}
              cards={cards}
              onClick={setEditTx}
            />
          ))
        }
      </Card>

      {editTx && <TxModal initial={editTx} onClose={() => setEditTx(null)} />}
    </div>
  )
}
