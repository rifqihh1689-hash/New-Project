import { createId } from '../lib/id'
import { newCard, review, type Grade } from '../domain/srs'
import type { Flashcard, ISODate } from '../types'
import { assertNoPatientIdentity } from './daily'
import { db } from './db'
import { bulkChange, bulkRemove, bulkRestore } from './bulk'

export interface CardInput {
  id?: string
  front: string
  back: string
  system?: string
  source?: Flashcard['source']
  /** undefined = tak berubah, null = hapus gambar. */
  frontImage?: Blob | null
  backImage?: Blob | null
  imageHint?: string
}

const stripImages = ({ frontImage: _f, backImage: _b, imageHint: _h, ...rest }: Flashcard): Flashcard => rest

/** Simpan kartu baru, atau ubah isi kartu yang ada (jadwal ulasan tidak diubah). */
export async function saveCard(input: CardInput, today: ISODate): Promise<Flashcard> {
  const front = input.front.trim()
  const back = input.back.trim()
  if (!front || !back) throw new Error('Sisi depan dan belakang harus diisi.')
  assertNoPatientIdentity(front, back)
  const now = Date.now()
  const prev = input.id ? await db.flashcards.get(input.id) : undefined
  const pick = (next: Blob | null | undefined, old: Blob | undefined) => (next === undefined ? old : (next ?? undefined))
  const frontImage = pick(input.frontImage, prev?.frontImage)
  const backImage = pick(input.backImage, prev?.backImage)
  const imageHint = input.imageHint ?? prev?.imageHint
  const images = { ...(frontImage ? { frontImage } : {}), ...(backImage ? { backImage } : {}), ...(imageHint ? { imageHint } : {}) }
  const card: Flashcard = prev
    ? { ...stripImages(prev), front, back, system: input.system || undefined, ...images, updatedAt: now }
    : {
        ...newCard({ front, back, source: input.source ?? 'manual', system: input.system || undefined }, today),
        ...images,
        id: createId('crd'),
        createdAt: now,
        updatedAt: now,
      }
  await db.flashcards.put(card)
  return card
}

export async function deleteCard(id: string): Promise<Flashcard | undefined> {
  const row = await db.flashcards.get(id)
  await db.flashcards.delete(id)
  return row
}

export const restoreCard = (c: Flashcard) => db.flashcards.put(c)

/** Nilai satu kartu; mengembalikan keadaan sebelumnya untuk Urungkan. */
export async function gradeCard(id: string, grade: Grade, today: ISODate): Promise<Flashcard | undefined> {
  const card = await db.flashcards.get(id)
  if (!card) return undefined
  await db.flashcards.put({ ...review(card, grade, today), updatedAt: Date.now() })
  return card
}

// ---------- Aksi massal (mode Pilih) ----------

export const deleteCards = (ids: Iterable<string>) => bulkRemove(db.flashcards, ids)
export const restoreCards = (rows: Flashcard[]) => bulkRestore(db.flashcards, rows)
/** Ganti sistem banyak kartu; mengembalikan keadaan lama untuk Urungkan (`restoreCards`). Kosong = tanpa sistem. */
export const setCardsSystem = (ids: Iterable<string>, system: string) =>
  bulkChange(db.flashcards, ids, { system: system.trim() || undefined })
