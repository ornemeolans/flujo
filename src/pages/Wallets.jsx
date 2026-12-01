import { useState } from 'react'
import { useStore, selectors } from '@/store'
import { Section, Empty, pressable } from '@/components/ui'
import WalletModal    from '@/components/modals/WalletModal'
import CardModal      from '@/components/modals/CardModal'
import CardDetailModal from '@/components/modals/CardDetailModal'
import TransferModal  from '@/components/modals/TransferModal'
import PayCardModal   from '@/components/modals/PayCardModal'
import LoanModal      from '@/components/modals/LoanModal'
import { AddWalletFlow, AddCardFlow } from '@/components/bcra/AddFlows'
import LinkModal, { pendingLinks } from '@/components/bcra/LinkModal'
import bcraStyles from '@/components/bcra/Bcra.module.css'
import styles from './Wallets.module.css'
import { fmt2, formatDate } from '@/utils'
import { fixedTermSummary } from '@/fixedTerm'
import { loanStatus, localISO } from '@shared/loans'

export default function Wallets() {
  const { wallets, cards, transactions, loans } = useStore()
  const [editWallet,   setEditWallet]   = useState(null)  // wallet obj | {}
  const [editCard,     setEditCard]     = useState(null)  // card obj   | {}
  const [detailCard,   setDetailCard]   = useState(null)  // card obj — show detail
  const [transferOpen, setTransferOpen] = useState(false)
  const [payingCard,   setPayingCard]   = useState(null)  // card obj
  const [editLoan,     setEditLoan]     = useState(null)  // loan obj   | {}
  const [addingWallet, setAddingWallet] = useState(false)
  const [addingCard,   setAddingCard]   = useState(false)
  const [linking,      setLinking]      = useState(null) // null | 'pending' | 'all'
  const toLink = pendingLinks(wallets, cards)

  const accounts = selectors.sortByBalance(wallets.filter(w => !selectors.isSavings(w)), transactions)
  const savings  = selectors.sortByBalance(wallets.filter(selectors.isSavings), transactions)

  function openCardDetail(card)  { setDetailCard(card) }
  function openCardEdit(card)    { setDetailCard(null); setEditCard(card) }
  function openCardPay(card)     { setDetailCard(null); setPayingCard(card) }

  return (
    <div className="animate-fadeUp">
      {toLink.length > 0 && (
        <div className={bcraStyles.banner} role="status">
          <span>Vinculá {toLink.length === 1 ? 'tu cuenta' : `tus ${toLink.length} cuentas y tarjetas`} con su banco</span>
          <button type="button" className={bcraStyles.bannerBtn} onClick={() => setLinking('pending')}>Revisar</button>
        </div>
      )}

      <Section title="Mis billeteras" action="+ Nueva" onAction={() => setAddingWallet(true)}>
        {accounts.length === 0
          ? <Empty icon="🏦" text="Agregá tu primera billetera" action="+ Agregar" onAction={() => setAddingWallet(true)} />
          : (
            <div className={styles.list}>
              {accounts.map(w => (
                <WalletCard key={w.id} wallet={w} transactions={transactions} onClick={() => setEditWallet(w)} />
              ))}
            </div>
          )
        }
        {wallets.length >= 2 && (
          <button className={styles.transferBtn} onClick={() => setTransferOpen(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/></svg>
            Transferir entre cuentas
          </button>
        )}
      </Section>

      <Section title="Ahorros" action="+ Nueva" onAction={() => setEditWallet({ savings: true })}>
        {savings.length === 0
          ? <Empty icon="💰" text="Separá lo que ahorrás de tu saldo disponible" action="+ Agregar" onAction={() => setEditWallet({ savings: true })} />
          : (
            <div className={styles.list}>
              {savings.map(w => (
                <WalletCard key={w.id} wallet={w} transactions={transactions} onClick={() => setEditWallet(w)} />
              ))}
            </div>
          )
        }
      </Section>

      <Section title="Tarjetas de crédito" action="+ Nueva" onAction={() => setAddingCard(true)}>
        {cards.length === 0
          ? <Empty icon="💳" text="Agregá una tarjeta de crédito" action="+ Agregar" onAction={() => setAddingCard(true)} />
          : cards.map(c => (
              <CCCard
                key={c.id} card={c} transactions={transactions}
                onClick={() => openCardDetail(c)}
                onPay={() => openCardPay(c)}
              />
            ))
        }
      </Section>

      {toLink.length === 0 && (wallets.some(w => w.type !== 'cash') || cards.length > 0) && (
        <button type="button" className={bcraStyles.manual} onClick={() => setLinking('all')}>Vincular cuentas y tarjetas con su banco</button>
      )}

      <Section title="Préstamos" action="+ Nuevo" onAction={() => setEditLoan({})}>
        {loans.length === 0
          ? <Empty icon="🏛️" text="Cargá un préstamo y sus cuotas se debitan solas al vencer" action="+ Agregar" onAction={() => setEditLoan({})} />
          : loans.map(l => (
              <LoanCard key={l.id} loan={l} wallets={wallets} transactions={transactions} onClick={() => setEditLoan(l)} />
            ))
        }
      </Section>

      {editWallet  !== null && <WalletModal  initial={editWallet.id ? editWallet : null} savings={editWallet.savings} onClose={() => setEditWallet(null)} />}
      {editCard    !== null && <CardModal    initial={editCard.id   ? editCard   : null} onClose={() => setEditCard(null)} />}
      {detailCard           && (
        <CardDetailModal
          card={detailCard}
          onClose={() => setDetailCard(null)}
          onEdit={() => openCardEdit(detailCard)}
          onPay={() => openCardPay(detailCard)}
        />
      )}
      {addingWallet         && <AddWalletFlow onClose={() => setAddingWallet(false)} />}
      {addingCard           && <AddCardFlow onClose={() => setAddingCard(false)} />}
      {linking              && <LinkModal all={linking === 'all'} onClose={() => setLinking(null)} />}
      {transferOpen         && <TransferModal onClose={() => setTransferOpen(false)} />}
      {payingCard           && <PayCardModal card={payingCard} onClose={() => setPayingCard(null)} />}
      {editLoan    !== null && <LoanModal    initial={editLoan.id   ? editLoan   : null} onClose={() => setEditLoan(null)} />}
    </div>
  )
}

function WalletCard({ wallet, transactions, onClick }) {
  const bal    = selectors.walletBalance(wallet, transactions)
  const yield_ = selectors.walletMonthlyYield(wallet, transactions)
  const term   = wallet.fixedTerm && fixedTermSummary(wallet, transactions, formatDate)
  return (
    <div className={styles.walletCard} {...pressable(onClick)}>
      <div className={styles.icon} style={{ '--tint': wallet.color||'#178C9E' }} aria-hidden="true">
        {wallet.icon || '💵'}
      </div>
      <div className={styles.info}>
        <div className={styles.name}>{wallet.name}</div>
        <div className={styles.sub}>{wallet.entityName && wallet.entityName !== wallet.name ? wallet.entityName : walletTypeLabel(wallet.type)}</div>
        {term ? <div className={styles.tna}>{term.line}</div> : wallet.tnaEnabled && <div className={styles.tna}>TNA {wallet.tna}%</div>}
      </div>
      <div className={styles.right}>
        <div className={`${styles.bal} ${bal < 0 ? styles.neg : ''}`}>{fmt2(bal)}</div>
        {term?.pending > 0 ? <div className={styles.yield}>+{fmt2(term.pending)} al vencer</div> : yield_ > 0 && <div className={styles.yield}>+{fmt2(yield_)}/mes</div>}
      </div>
    </div>
  )
}

function CCCard({ card, transactions, onClick, onPay }) {
  const { currentMonth: m, currentYear: y } = useStore()
  const nextM = m === 11 ? 0 : m + 1
  const nextY = m === 11 ? y + 1 : y
  const current = selectors.cardPeriodTotal(card, transactions, m, y)
  const next    = selectors.cardPeriodTotal(card, transactions, nextM, nextY)
  return (
    <div className={styles.ccCard}>
      <div className={styles.ccHead} {...pressable(onClick)}>
        <div className={styles.icon} style={{ '--tint': card.color||'#A3296B' }} aria-hidden="true">
          {card.icon || '💳'}
        </div>
        <div className={styles.info}>
          <div className={styles.name}>{card.name}</div>
          <div className={styles.sub}>Cierra el día {card.closeDay} · Toca para ver consumos</div>
        </div>
      </div>
      <div className={styles.ccPills}>
        <div className={styles.ccPill}>
          <div className={styles.pillLbl}>Resumen actual</div>
          <div className={`${styles.pillVal} ${styles.neg}`}>{fmt2(current)}</div>
        </div>
        <div className={styles.ccPill}>
          <div className={styles.pillLbl}>Próximo resumen</div>
          <div className={`${styles.pillVal} ${styles.muted}`}>{fmt2(next)}</div>
        </div>
      </div>
      {current > 0 && (
        <button className={styles.payBtn} onClick={e => { e.stopPropagation(); onPay() }}>
          Pagar resumen — {fmt2(current)}
        </button>
      )}
    </div>
  )
}

function LoanCard({ loan, wallets, transactions, onClick }) {
  const status = loanStatus(loan, transactions)
  const wallet = wallets.find(w => w.id === loan.walletId)
  const today  = localISO()
  const overdue = status.next && status.next.date < today
  return (
    <div className={styles.ccCard} {...pressable(onClick)}>
      <div className={styles.ccHead}>
        <div className={styles.icon} style={{ '--tint': 'var(--purple)' }} aria-hidden="true">🏛️</div>
        <div className={styles.info}>
          <div className={styles.name}>{loan.name}</div>
          <div className={styles.sub}>
            {status.done ? 'Pagado ✓' : `Cuota ${status.next.n} de ${status.total} · Débito desde ${wallet?.name ?? 'billetera eliminada'}`}
          </div>
        </div>
      </div>
      <div className={styles.loanBar} role="progressbar" aria-label="Cuotas pagadas" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.paid}>
        <div style={{ transform: `scaleX(${status.paid / status.total})` }} />
      </div>
      {!status.done && (
        <div className={styles.ccPills}>
          <div className={styles.ccPill}>
            <div className={styles.pillLbl}>{overdue ? 'Vencida sin debitar' : `Vence ${formatDate(status.next.date)}`}</div>
            <div className={`${styles.pillVal} ${styles.neg}`}>{fmt2(status.next.amount)}</div>
          </div>
          <div className={styles.ccPill}>
            <div className={styles.pillLbl}>Resta pagar</div>
            <div className={`${styles.pillVal} ${styles.muted}`}>{fmt2(status.remaining)}</div>
          </div>
        </div>
      )}
    </div>
  )
}

function walletTypeLabel(type) {
  const map = { cash: 'Efectivo', virtual: 'Virtual', bank: 'Banco', savings: 'Ahorros', other: 'Otro' }
  return map[type] ?? type
}