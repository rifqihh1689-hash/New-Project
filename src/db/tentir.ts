import { TENTIR_CATEGORY_ID } from '../domain/money'
import { DEFAULT_TENTIR_RATE } from '../domain/tentir'
import { createId } from '../lib/id'
import type { ISODate, TentirSession, Transaction } from '../types'
import { assertNoPatientIdentity } from './daily'
import { db } from './db'
import { loadProfile, updateProfile } from './structure'

export { TENTIR_CATEGORY_ID }

export type SessionInput = Omit<TentirSession, 'id' | 'createdAt' | 'updatedAt' | 'transactionId'> & { id?: string }

/** Sesi tentir tidak pernah mengubah jam berhenti kerja: lembur hanya diisi sendiri di "Tutup hari". */
export interface SaveResult {
  id: string
}

/**
 * Menyimpan sesi. Sesi lunas otomatis jadi transaksi pemasukan (diperbarui bila sesi diubah,
 * dihapus bila status lunas dicabut). Inisial & topik dicek identitas pasien.
 */
export async function saveSession(input: SessionInput): Promise<SaveResult> {
  const student = input.student.trim().toUpperCase()
  const topic = input.topic.trim()
  assertNoPatientIdentity(student, topic)
  if (!(input.hours > 0)) throw new Error('Durasi sesi belum diisi.')
  const now = Date.now()
  const id = input.id ?? createId('tnt')
  const prev = input.id ? await db.tentirSessions.get(input.id) : undefined
  let transactionId = prev?.transactionId ?? null
  await db.transaction('rw', db.tentirSessions, db.transactions, async () => {
    if (input.paid && input.fee > 0) {
      const tx: Transaction = {
        id: transactionId ?? createId('trx'),
        amount: input.fee,
        type: 'income',
        categoryId: TENTIR_CATEGORY_ID,
        date: input.date,
        note: `Tentir ${student}${topic ? ` · ${topic}` : ''}`,
        tentirSessionId: id,
        createdAt: now,
        updatedAt: now,
      }
      if (transactionId) {
        const old = await db.transactions.get(transactionId)
        if (old) tx.createdAt = old.createdAt
      }
      await db.transactions.put(tx)
      transactionId = tx.id
    } else if (transactionId) {
      await db.transactions.delete(transactionId)
      transactionId = null
    }
    await db.tentirSessions.put({
      ...input,
      id,
      student,
      topic,
      transactionId,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    })
  })
  return { id }
}

export async function setPaid(session: TentirSession, paid: boolean): Promise<void> {
  await saveSession({ ...session, paid })
}

/** Tandai banyak sesi lunas/belum (transaksi pemasukan ikut dibuat/dihapus); mengembalikan sesi lama untuk Urungkan. */
export async function setPaidMany(sessions: TentirSession[], paid: boolean): Promise<TentirSession[]> {
  const prev: TentirSession[] = []
  for (const s of sessions) {
    const fresh = (await db.tentirSessions.get(s.id)) ?? s
    if (fresh.paid === paid) continue
    prev.push(fresh)
    await saveSession({ ...fresh, paid })
  }
  return prev
}

export interface Removed {
  session: TentirSession
  tx: Transaction | undefined
}

export async function deleteSession(id: string): Promise<Removed | null> {
  const session = await db.tentirSessions.get(id)
  if (!session) return null
  const tx = session.transactionId ? await db.transactions.get(session.transactionId) : undefined
  await db.transaction('rw', db.tentirSessions, db.transactions, async () => {
    if (session.transactionId) await db.transactions.delete(session.transactionId)
    await db.tentirSessions.delete(id)
  })
  return { session, tx }
}

export async function restoreSession({ session, tx }: Removed): Promise<void> {
  await db.transaction('rw', db.tentirSessions, db.transactions, async () => {
    if (tx) await db.transactions.put(tx)
    await db.tentirSessions.put(session)
  })
}

export async function loadSessions(from?: ISODate, to?: ISODate): Promise<TentirSession[]> {
  const list =
    from && to ? await db.tentirSessions.where('date').between(from, to, true, true).toArray() : await db.tentirSessions.toArray()
  return list.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? ''))
}

export async function loadTentirRate(): Promise<number> {
  return (await loadProfile()).tentirRate ?? DEFAULT_TENTIR_RATE
}

export async function saveTentirSettings(changes: { rate?: number; min?: number; max?: number }): Promise<void> {
  const profile = await loadProfile()
  const capacity = { ...profile.tentirCapacity }
  if (changes.min != null) capacity.min = changes.min
  if (changes.max != null) capacity.max = changes.max
  if (capacity.min > capacity.max) throw new Error('Kapasitas minimum harus ≤ maksimum.')
  await updateProfile({
    tentirCapacity: capacity,
    ...(changes.rate != null ? { tentirRate: changes.rate } : {}),
  })
}

/** Hapus banyak sesi (transaksi gaji tiap sesi ikut dihapus); Urungkan lewat `restoreSessions`. */
export async function deleteSessions(ids: Iterable<string>): Promise<Removed[]> {
  const out: Removed[] = []
  for (const id of ids) {
    const r = await deleteSession(id)
    if (r) out.push(r)
  }
  return out
}
export async function restoreSessions(list: Removed[]): Promise<void> {
  for (const r of list) await restoreSession(r)
}
