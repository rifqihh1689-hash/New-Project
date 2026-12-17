import { Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '../../components/toast-context'
import { undoAutoProposal } from '../../db/proposals'
import type { BerandaData } from './data'

const KEY = 'qawwam:autolog-seen'
const seen = (): string[] => JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]

/** "Dicatat lewat Claude": catatan harian yang diterapkan otomatis, dengan Urungkan. */
export function AutoLogNotice({ data }: { data: BerandaData }) {
  const toast = useToast()
  const [hidden, setHidden] = useState(seen)
  const logs = data.autoLogs.filter((l) => !hidden.includes(l.id))
  if (!logs.length) return null
  const hide = (id: string) => {
    const next = [...seen(), id].slice(-30)
    localStorage.setItem(KEY, JSON.stringify(next))
    setHidden(next)
  }
  return (
    <>
      {logs.map((l) => (
        <div
          key={l.id}
          role="status"
          className="mb-3.5 flex items-start gap-2.5 rounded-[14px] border border-line bg-surface px-3.5 py-2.5 text-[13.5px]"
        >
          <Sparkles size={16} className="mt-0.5 shrink-0 text-tentir-ink" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <b className="font-semibold">Dicatat lewat Claude</b> · {l.summary}
            {l.result && <span className="block text-xs text-muted">{l.result}</span>}
          </span>
          <button
            type="button"
            className="shrink-0 font-medium text-tentir-ink"
            onClick={async () => {
              await undoAutoProposal(l.id)
              toast({ message: 'Catatan dari Claude diurungkan.' })
            }}
          >
            Urungkan
          </button>
          <button type="button" className="shrink-0 rounded-full p-0.5 text-faint" aria-label="Tutup" onClick={() => hide(l.id)}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
    </>
  )
}
