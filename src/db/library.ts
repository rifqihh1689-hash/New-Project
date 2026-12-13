import { bookKey } from '../domain/library'
import { createId } from '../lib/id'
import type { Book, BookType } from '../types'
import { db } from './db'
import { bulkRemove, bulkRestore } from './bulk'

export interface BookInput {
  id?: string
  title: string
  type: BookType
  system?: string
  rotation?: string
  sizeMb?: number
  driveId?: string
  link: string
}

/** Menambah buku katalog yang belum ada (kunci: ID Drive, atau judul + jenis). */
export async function addBooks(items: BookInput[]): Promise<{ added: number; skipped: number }> {
  const have = new Set((await db.books.toArray()).map(bookKey))
  const now = Date.now()
  const rows: Book[] = []
  let skipped = 0
  for (const it of items) {
    const key = bookKey(it)
    if (have.has(key)) {
      skipped++
      continue
    }
    have.add(key)
    const { id: _id, ...fields } = it
    void _id
    rows.push({ ...fields, id: createId('bok'), createdAt: now, updatedAt: now })
  }
  if (rows.length) await db.books.bulkPut(rows)
  return { added: rows.length, skipped }
}

export async function saveBook(input: BookInput): Promise<Book> {
  const title = input.title.trim()
  if (!title) throw new Error('Judul buku belum diisi.')
  if (!/^https:\/\//i.test(input.link.trim())) throw new Error('Tautan harus diawali https://.')
  const prev = input.id ? await db.books.get(input.id) : undefined
  const now = Date.now()
  const clean = <T>(v: T | '' | undefined) => (v === '' || v === undefined ? undefined : v)
  const book: Book = {
    id: input.id ?? createId('bok'),
    title,
    type: input.type,
    link: input.link.trim(),
    system: clean(input.system),
    rotation: clean(input.rotation?.trim()),
    sizeMb: input.sizeMb,
    driveId: clean(input.driveId?.trim()),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  }
  await db.books.put(book)
  return book
}

export async function deleteBook(id: string): Promise<Book | undefined> {
  const row = await db.books.get(id)
  await db.books.delete(id)
  return row
}
export const restoreBook = (b: Book) => db.books.put(b)
export const deleteBooks = (ids: Iterable<string>) => bulkRemove(db.books, [...ids])
export const restoreBooks = (rows: Book[]) => bulkRestore(db.books, rows)
