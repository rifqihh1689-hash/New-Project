import { CloudOff } from 'lucide-react'
import { useState } from 'react'
import { syncWarning, useSyncInfo } from '../../db/cloud'

/** Spanduk di Beranda bila data belum aman tersinkron. Bisa disembunyikan untuk hari ini; tidak muncul lagi sampai berubah. */
export function SyncNotice() {
  const info = useSyncInfo()
  const [hiddenFor, setHiddenFor] = useState<string | null>(null)
  const text = syncWarning(info.mode, info.lastSyncedAt, info.now, info.detail)
  if (!text || hiddenFor === text) return null
  return (
    <div role="status" className="mb-3.5 flex items-start gap-2.5 rounded-[14px] border border-line bg-surface px-3.5 py-2.5 text-[13.5px]">
      <CloudOff size={16} className="mt-0.5 shrink-0 text-uang" aria-hidden="true" />
      <span className="min-w-0 flex-1">{text}</span>
      <a href="#/setelan" className="shrink-0 text-faint hover:text-text">
        Setelan →
      </a>
      <button type="button" className="shrink-0 text-faint hover:text-text" onClick={() => setHiddenFor(text)} aria-label="Sembunyikan">
        ✕
      </button>
    </div>
  )
}
