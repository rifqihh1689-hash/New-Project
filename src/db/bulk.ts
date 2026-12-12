import type { EntityTable } from 'dexie'
import { db } from './db'

type Row = { id: string }

/** Hapus banyak baris sekaligus (satu transaksi); mengembalikan baris yang benar-benar ada, untuk Urungkan. */
export async function bulkRemove<T extends Row>(table: EntityTable<T, 'id'>, ids: Iterable<string>): Promise<T[]> {
  const list = [...ids]
  return db.transaction('rw', table, async () => {
    const rows = (await table.bulkGet(list as never[])).filter((r): r is T => !!r)
    await table.bulkDelete(rows.map((r) => r.id) as never[])
    return rows
  })
}

/** Kembalikan baris yang dihapus/diubah (juga dipakai untuk Urungkan perubahan massal). */
export async function bulkRestore<T extends Row>(table: EntityTable<T, 'id'>, rows: T[]): Promise<void> {
  if (rows.length) await table.bulkPut(rows)
}

/** Ubah banyak baris; mengembalikan keadaan lama mereka (untuk Urungkan lewat `bulkRestore`). */
export async function bulkChange<T extends Row>(table: EntityTable<T, 'id'>, ids: Iterable<string>, changes: Partial<T>): Promise<T[]> {
  const list = [...ids]
  const now = Date.now()
  return db.transaction('rw', table, async () => {
    const rows = (await table.bulkGet(list as never[])).filter((r): r is T => !!r)
    await table.bulkPut(rows.map((r) => ({ ...r, ...changes, updatedAt: now })))
    return rows
  })
}
