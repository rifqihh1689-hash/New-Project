import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

/** Bagian yang bisa dilipat: judul + ringkasan di satu baris, isi muncul saat diketuk. */
export function Fold({
  label,
  hint,
  defaultOpen = false,
  children,
  className = '',
}: {
  label: string
  /** Ringkasan di kanan (mis. jumlah). */
  hint?: string
  defaultOpen?: boolean
  children: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 py-2 text-left text-[13.5px]"
      >
        <span className="flex-1 font-medium">{label}</span>
        {hint && <span className="text-xs text-muted tabular-nums">{hint}</span>}
        <ChevronDown size={15} aria-hidden="true" className={`shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id={id} hidden={!open}>
        {open && children}
      </div>
    </div>
  )
}
