/** Perpustakaan: katalog buku ajar dari Google Drive. Murni (dipakai app dan importer). */
import type { Book, BookType } from '../types'

export const BOOK_TYPES: BookType[] = ['buku ajar', 'atlas', 'panduan', 'catatan']

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Jenis dari teks bebas ("Buku Ajar", "buku_ajar", "atlas", ...); tidak dikenal → null. */
export function parseBookType(value: string): BookType | null {
  const v = norm(value)
  if (!v) return null
  return BOOK_TYPES.find((t) => t === v) ?? (v === 'buku' || v === 'textbook' ? 'buku ajar' : null)
}

/** Hanya tautan https yang boleh dibuka (menolak javascript:, data:, dll.). */
export function safeLink(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/** ID berkas Drive: huruf, angka, `-`, `_`. */
export const isDriveId = (value: string) => /^[A-Za-z0-9_-]{10,}$/.test(value.trim())

export const driveLink = (driveId: string) => `https://drive.google.com/file/d/${driveId.trim()}/view`

/** Kunci pencegah entri ganda: ID Drive bila ada, jika tidak judul + jenis. */
export const bookKey = (b: Pick<Book, 'title' | 'type' | 'driveId'>) =>
  b.driveId ? `d:${b.driveId.trim()}` : `t:${norm(b.title)}|${b.type}`

export interface BookFilter {
  query: string
  system: string
  rotation: string
  type: string
}

/** Cari di judul, sistem, stase, dan jenis (semua kata harus cocok); lalu saring per bidang. */
export function filterBooks(books: Book[], f: BookFilter): Book[] {
  const words = norm(f.query).split(' ').filter(Boolean)
  return books.filter((b) => {
    if (f.system && (f.system === '__kosong' ? !!b.system : b.system !== f.system)) return false
    if (f.rotation && (f.rotation === '__kosong' ? !!b.rotation : b.rotation !== f.rotation)) return false
    if (f.type && b.type !== f.type) return false
    if (!words.length) return true
    const hay = norm(`${b.title} ${b.system ?? ''} ${b.rotation ?? ''} ${b.type}`)
    return words.every((w) => hay.includes(w))
  })
}

export type BookGrouping = 'sistem' | 'stase' | 'jenis' | 'semua'

export interface BookGroup {
  name: string
  books: Book[]
}

const NONE = 'Tanpa sistem/stase'

/** Kelompokkan (urut abjad, "tanpa" terakhir); buku diurutkan menurut judul. */
export function groupBooks(books: Book[], by: BookGrouping): BookGroup[] {
  const sorted = [...books].sort((a, b) => a.title.localeCompare(b.title, 'id', { numeric: true }))
  if (by === 'semua') return [{ name: 'Semua buku', books: sorted }]
  const keyOf = (b: Book) => (by === 'sistem' ? b.system : by === 'stase' ? b.rotation : b.type) || ''
  const map = new Map<string, Book[]>()
  for (const b of sorted) {
    const k = keyOf(b)
    map.set(k, [...(map.get(k) ?? []), b])
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'id')))
    .map(([name, list]) => ({ name: name || (by === 'sistem' ? 'Tanpa sistem' : by === 'stase' ? 'Tanpa stase' : NONE), books: list }))
}

export function sizeLabel(mb: number | undefined): string {
  if (mb == null) return ''
  return mb >= 1024 ? `${(mb / 1024).toFixed(1).replace('.', ',')} GB` : `${mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)} MB`
}
