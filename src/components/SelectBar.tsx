import { CheckSquare, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Selection } from '../lib/selection'

/** Tombol "Pilih" di header kartu; hilang bila daftar kosong atau mode sudah aktif. */
export function SelectToggle({ sel, total }: { sel: Selection; total: number }) {
  if (sel.active || total < 1) return null
  return (
    <button type="button" className="btn-ghost -my-1 border border-line py-1.5 text-[13px]" onClick={sel.enter}>
      <CheckSquare size={15} aria-hidden="true" /> Pilih
    </button>
  )
}

/**
 * Bilah mode Pilih, menempel di atas bilah tab: jumlah terpilih, Pilih semua/Kosongkan, Batal, dan
 * tombol aksi (children) yang hanya aktif bila ada yang terpilih.
 */
export function SelectBar({ sel, total, children }: { sel: Selection; total: number; children?: ReactNode }) {
  if (!sel.active) return null
  return (
    <>
      <div className="h-24" aria-hidden="true" />
      <div
        role="toolbar"
        aria-label="Aksi item terpilih"
        className="fixed inset-x-0 bottom-[calc(64px+var(--safe-bottom))] z-40 mx-auto flex w-[calc(100%-24px)] max-w-md flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2 shadow-lg md:bottom-4"
      >
        <span className="text-[13px] font-medium tabular-nums" aria-live="polite">
          {sel.count} dipilih
        </span>
        <button type="button" className="text-[13px] underline" onClick={sel.allSelected ? sel.clear : sel.selectAll}>
          {sel.allSelected ? 'Kosongkan' : `Pilih semua (${total})`}
        </button>
        <span className="ml-auto flex items-center gap-1.5">{children}</span>
        <button type="button" className="btn-ghost p-1.5" aria-label="Batal pilih" onClick={sel.exit}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </>
  )
}

/**
 * Tombol aksi massal yang berisiko (hapus; setujui usulan): ≥ `threshold` item butuh ketukan kedua ("Yakin hapus 23?") tanpa dialog;
 * kembali ke semula bila jumlah berubah atau dibiarkan 4 detik.
 */
export function BulkDelete({
  count,
  onConfirm,
  label = 'Hapus',
  verb = 'hapus',
  threshold = 10,
}: {
  count: number
  onConfirm: () => void
  label?: string
  /** Kata kerja di "Yakin … N?". */
  verb?: string
  /** Mulai jumlah ini ketukan kedua dibutuhkan. */
  threshold?: number
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = window.setTimeout(() => setArmed(false), 4000)
    return () => window.clearTimeout(t)
  }, [armed])
  const [prev, setPrev] = useState(count)
  if (prev !== count) {
    setPrev(count)
    setArmed(false)
  }
  return (
    <button
      type="button"
      disabled={!count}
      className={`btn-ghost border px-2.5 py-1.5 text-[13px] disabled:opacity-40 ${armed ? 'border-danger text-danger!' : 'border-line text-text'}`}
      onClick={() => {
        if (count >= threshold && !armed) setArmed(true)
        else {
          setArmed(false)
          onConfirm()
        }
      }}
    >
      {armed ? `Yakin ${verb} ${count}?` : `${label} (${count})`}
    </button>
  )
}

/** Tombol aksi massal lain. */
export function BulkAction({ count, onClick, children }: { count: number; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={!count}
      className="btn-ghost border border-line px-2.5 py-1.5 text-[13px] text-text disabled:opacity-40"
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** Pilihan massal (mis. ganti sistem/peran): memilih nilai langsung menerapkannya ke semua item terpilih. */
export function BulkSelect({
  count,
  label,
  options,
  onPick,
}: {
  count: number
  label: string
  options: { value: string; label: string }[]
  onPick: (value: string) => void
}) {
  return (
    <select
      aria-label={label}
      disabled={!count}
      value=""
      className="field w-auto max-w-[9.5rem] px-2 py-1.5 text-[13px] disabled:opacity-40"
      onChange={(e) => e.target.value !== '' && onPick(e.target.value === '__kosong' ? '' : e.target.value)}
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
