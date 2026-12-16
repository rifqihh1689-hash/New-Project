/**
 * Alamat aksi: membuka `…/New-Project/?aksi=pulang` (atau `#/?aksi=pulang`) menjalankan satu aksi cepat,
 * supaya bisa dipasang sebagai tombol di app Shortcuts iPhone (widget, Lock Screen, Control Center).
 */
export const AKSI = ['pulang', 'tentir', 'tidur', 'bangun', 'uang'] as const
export type Aksi = (typeof AKSI)[number]

/** Baca `aksi` dari query biasa atau query di dalam hash; `null` bila tidak ada atau tidak dikenal. */
export function parseAksi(search: string, hash: string): Aksi | null {
  const fromHash = hash.includes('?') ? hash.slice(hash.indexOf('?')) : ''
  for (const q of [search, fromHash]) {
    const v = new URLSearchParams(q).get('aksi')?.trim().toLowerCase()
    if (v && (AKSI as readonly string[]).includes(v)) return v as Aksi
  }
  return null
}

/** Buang `aksi` dari alamat (tanpa memuat ulang) supaya muat ulang halaman tidak menjalankannya lagi. */
export function stripAksi(href: string): string {
  const url = new URL(href)
  url.searchParams.delete('aksi')
  const h = url.hash.indexOf('?')
  if (h >= 0) {
    const q = new URLSearchParams(url.hash.slice(h + 1))
    q.delete('aksi')
    const rest = q.toString()
    url.hash = url.hash.slice(0, h) + (rest ? `?${rest}` : '')
  }
  return url.toString()
}
