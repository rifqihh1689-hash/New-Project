import { useCallback, useMemo, useState } from 'react'

export interface Selection {
  /** Mode Pilih sedang aktif. */
  active: boolean
  ids: ReadonlySet<string>
  count: number
  allSelected: boolean
  has: (id: string) => boolean
  toggle: (id: string) => void
  selectAll: () => void
  clear: () => void
  enter: () => void
  exit: () => void
}

/**
 * Mode Pilih untuk daftar: `items` = SELURUH daftar (bukan hanya yang tampil), jadi "Pilih semua" mencakup
 * yang tersembunyi di balik "Tampilkan semua". Id yang sudah hilang dari daftar dibuang otomatis, dan mode
 * berhenti sendiri saat daftar kosong.
 */
export function useSelection(items: readonly { id: string }[]): Selection {
  const [active, setActive] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const present = useMemo(() => new Set(items.map((i) => i.id)), [items])
  // Hanya id yang masih ada; dihitung saat render sehingga tidak ada kilatan jumlah salah.
  const ids = useMemo(() => new Set([...picked].filter((id) => present.has(id))), [picked, present])

  // Daftar jadi kosong → mode berhenti (disesuaikan saat render, bukan lewat efek).
  if (active && !items.length) {
    setActive(false)
    setPicked(new Set())
  }

  const toggle = useCallback((id: string) => {
    setPicked((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const selectAll = useCallback(() => setPicked(new Set(present)), [present])
  const clear = useCallback(() => setPicked(new Set()), [])
  const enter = useCallback(() => setActive(true), [])
  const exit = useCallback(() => {
    setActive(false)
    setPicked(new Set())
  }, [])
  const has = useCallback((id: string) => ids.has(id), [ids])

  return {
    active: active && items.length > 0,
    ids,
    count: ids.size,
    allSelected: items.length > 0 && ids.size === items.length,
    has,
    toggle,
    selectAll,
    clear,
    enter,
    exit,
  }
}
