import toast from 'react-hot-toast'
import { isDemoMode } from './demo-mode'

// The demo has no backend that could send anything, so it says what production would do
export function showDemoDelivery({ notify_push, notify_whatsapp }) {
  if (!isDemoMode()) return
  const channels = [notify_push && 'push', notify_whatsapp && 'WhatsApp'].filter(Boolean)
  if (channels.length === 0) return
  toast(`Demo: powiadomienie ${channels.join(' i ')} nie zostało wysłane. W pełnej wersji trafi do kierowców.`, {
    icon: '📣',
    duration: 5000
  })
}
