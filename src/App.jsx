import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useStore } from '@/store'
import { startAutoSync, useAuth } from '@/store/auth'
import Layout from '@/components/Layout'
import Home from '@/pages/Home'
// Code splitting: Inicio va en el bundle principal; el resto (y recharts, que
// solo usa Análisis) se descarga al abrir cada pantalla y queda en el cache offline
const Transactions = lazy(() => import('@/pages/Transactions'))
const Wallets      = lazy(() => import('@/pages/Wallets'))
const Analytics    = lazy(() => import('@/pages/Analytics'))
const Settings     = lazy(() => import('@/pages/Settings'))
const Split        = lazy(() => import('@/pages/Split'))
const AuthAction   = lazy(() => import('@/pages/AuthAction'))
import Spinner from '@/components/ui/Spinner'

export default function App() {
  const { loading, loadAll } = useStore()

  useEffect(() => {
    loadAll().then(async () => {
      // /?demo=1 (enlace "Probar demo" de la landing): carga datos de ejemplo si la app está vacía
      const params = new URLSearchParams(location.search)
      if (params.has('demo')) {
        const { wallets, transactions } = useStore.getState()
        if (!wallets.length && !transactions.length && !useAuth.getState().user) await useStore.getState().loadDemo()
        params.delete('demo')
        history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : ''))
      }
      startAutoSync()
    })
  }, [loadAll])

  if (loading) {
    return (
      <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100dvh', flexDirection:'column', gap:16 }}>
        <div style={{ fontFamily:'var(--font-serif)', fontSize:32, color:'var(--text)' }}>
          flu<span style={{ color:'var(--accent)' }}>jo</span>
        </div>
        <Spinner />
      </div>
    )
  }

  return (
    <Layout>
      <Suspense fallback={<div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Spinner /></div>}>
      <Routes>
        <Route path="/"             element={<Home />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/split"        element={<Split />} />
        <Route path="/wallets"      element={<Wallets />} />
        <Route path="/analytics"    element={<Analytics />} />
        <Route path="/settings"     element={<Settings />} />
        <Route path="/auth/:action" element={<AuthAction />} />
        <Route path="*"             element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </Layout>
  )
}
