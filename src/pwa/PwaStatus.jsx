import { useRegisterSW } from 'virtual:pwa-register/react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useOnline } from './install'
import { useAuth } from '@/store/auth'
import styles from './PwaStatus.module.css'

const HOUR = 60 * 60 * 1000

// Avisos globales de la PWA: sin conexión, versión nueva disponible y sesión vencida.
// El service worker está en modo "prompt": la versión nueva se aplica cuando
// la persona toca "Actualizar", así no se recarga en medio de una carga.
export default function PwaStatus() {
  const online = useOnline()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // Sin sesión no se sincroniza ni funciona la IA: tiene que verse en cualquier pantalla
  const expired = useAuth(s => !s.token && s.sessionExpired)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Una app instalada puede quedar abierta días: buscar versiones nuevas cada hora
      if (registration) setInterval(() => registration.update(), HOUR)
    },
  })

  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      {!online && (
        <div className={`${styles.banner} ${styles.offline}`}>
          <span className={styles.dot} aria-hidden="true" />
          Sin conexión · tus cambios se guardan y se sincronizan al volver
        </div>
      )}
      {expired && pathname !== '/settings' && (
        <div className={`${styles.banner} ${styles.update}`}>
          <span>Tu sesión venció: volvé a entrar para sincronizar y usar la IA</span>
          <button type="button" className={styles.action} onClick={() => navigate('/settings')}>
            Iniciar sesión
          </button>
        </div>
      )}
      {needRefresh && (
        <div className={`${styles.banner} ${styles.update}`}>
          <span>Hay una versión nueva de Flujo</span>
          <button type="button" className={styles.action} onClick={() => updateServiceWorker(true)}>
            Actualizar
          </button>
        </div>
      )}
    </div>
  )
}
