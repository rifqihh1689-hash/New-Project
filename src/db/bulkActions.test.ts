import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { db } from './db'
import { saveCard, deleteCards, restoreCards, setCardsSystem } from './cards'
import { saveNote, deleteNotes, restoreNotes, setNotesRole } from './notes'
import { addTask, deleteTasks, restoreTasks, setTasksDone, moveTasksTo } from './daily'
import { saveSession, deleteSessions, restoreSessions, setPaidMany } from './tentir'
import { deleteTransactions, restoreTransactions } from './money'
import { addProposal, approveMany, rejectMany, deleteProposals, loadProposals } from './proposals'

beforeEach(resetDatabase)
const TODAY = '2026-12-09'

describe('aksi massal', () => {
  it('hapus kartu banyak lalu pulihkan, abaikan id yang tidak ada', async () => {
    const a = await saveCard({ front: 'A', back: 'a' }, TODAY)
    const b = await saveCard({ front: 'B', back: 'b' }, TODAY)
    await saveCard({ front: 'C', back: 'c' }, TODAY)
    const rows = await deleteCards([a.id, b.id, 'ngawur'])
    expect(rows).toHaveLength(2)
    expect(await db.flashcards.count()).toBe(1)
    await restoreCards(rows)
    expect(await db.flashcards.count()).toBe(3)
  })

  it('ganti sistem kartu massal; Urungkan mengembalikan nilai lama', async () => {
    const a = await saveCard({ front: 'A', back: 'a', system: 'Kardio' }, TODAY)
    const b = await saveCard({ front: 'B', back: 'b' }, TODAY)
    const before = await setCardsSystem([a.id, b.id], 'Respi')
    expect((await db.flashcards.get(a.id))?.system).toBe('Respi')
    expect((await db.flashcards.get(b.id))?.system).toBe('Respi')
    await restoreCards(before)
    expect((await db.flashcards.get(a.id))?.system).toBe('Kardio')
    expect((await db.flashcards.get(b.id))?.system).toBeUndefined()
  })

  it('catatan: ganti peran massal dan hapus', async () => {
    const n = await saveNote({ text: 'satu', roleId: null, color: null, pinned: false })
    const m = await saveNote({ text: 'dua', roleId: null, color: null, pinned: false })
    const before = await setNotesRole([n.id, m.id], 'role-x')
    expect((await db.notes.get(n.id))?.roleId).toBe('role-x')
    await restoreNotes(before)
    expect((await db.notes.get(n.id))?.roleId).toBeFalsy()
    const rows = await deleteNotes([n.id, m.id])
    expect(await db.notes.count()).toBe(0)
    await restoreNotes(rows)
    expect(await db.notes.count()).toBe(2)
  })

  it('tugas: selesai massal, pindah tanggal, hapus; semua bisa diurungkan', async () => {
    const a = await addTask({ title: 'A', date: TODAY })
    const b = await addTask({ title: 'B', date: TODAY })
    const done = await setTasksDone([a.id, b.id], true)
    expect((await db.tasks.get(a.id))?.done).toBe(true)
    expect((await db.tasks.get(a.id))?.doneAt).toBeTypeOf('number')
    await restoreTasks(done)
    expect((await db.tasks.get(a.id))?.done).toBe(false)
    const moved = await moveTasksTo([a.id, b.id], '2026-12-10')
    expect((await db.tasks.get(b.id))?.date).toBe('2026-12-10')
    await restoreTasks(moved)
    expect((await db.tasks.get(b.id))?.date).toBe(TODAY)
    const rows = await deleteTasks([a.id, b.id])
    expect(await db.tasks.count()).toBe(0)
    await restoreTasks(rows)
    expect(await db.tasks.count()).toBe(2)
  })

  it('sesi tentir: hapus massal ikut menghapus transaksi gajinya; Urungkan memulihkan keduanya', async () => {
    const base = { student: 'AB', topic: 'Kardio', date: TODAY, start: null, hours: 1, fee: 100000 }
    const s1 = await saveSession({ ...base, paid: true })
    const s2 = await saveSession({ ...base, paid: false })
    expect(await db.transactions.count()).toBe(1)
    const removed = await deleteSessions([s1.id, s2.id])
    expect(await db.tentirSessions.count()).toBe(0)
    expect(await db.transactions.count()).toBe(0)
    await restoreSessions(removed)
    expect(await db.tentirSessions.count()).toBe(2)
    expect(await db.transactions.count()).toBe(1)
  })

  it('transaksi: yang berasal dari Tentir dilewati dan dihitung', async () => {
    const s = await saveSession({ student: 'AB', topic: 'T', date: TODAY, start: null, hours: 1, fee: 50000, paid: true })
    const tentirTx = (await db.transactions.toArray())[0]
    expect(tentirTx.tentirSessionId).toBe(s.id)
    const now = Date.now()
    await db.transactions.put({
      id: 'tx1',
      type: 'expense',
      amount: 1000,
      categoryId: 'c',
      date: TODAY,
      createdAt: now,
      updatedAt: now,
    } as never)
    const { removed, skipped } = await deleteTransactions([tentirTx.id, 'tx1'])
    expect(removed.map((t) => t.id)).toEqual(['tx1'])
    expect(skipped).toBe(1)
    await restoreTransactions(removed)
    expect(await db.transactions.count()).toBe(2)
  })

  it('usulan: tolak massal, setujui massal, hapus hanya yang sudah diputuskan', async () => {
    const p1 = await addProposal('Satu', [{ kind: 'tugas', judul: 'Tugas satu', tanggal: TODAY }])
    const p2 = await addProposal('Dua', [{ kind: 'tugas', judul: 'Tugas dua', tanggal: TODAY }])
    const p3 = await addProposal('Tiga', [{ kind: 'tugas', judul: 'Tugas tiga', tanggal: TODAY }])
    expect(await rejectMany([p1.id])).toEqual([p1.id])
    expect(await rejectMany([p1.id])).toEqual([])
    const res = await approveMany([p2.id, p1.id], TODAY)
    expect(res).toEqual({ done: 1, failed: 1, review: 0 })
    const removed = await deleteProposals([p1.id, p2.id, p3.id])
    expect(removed.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort())
    expect((await loadProposals()).map((p) => p.id)).toEqual([p3.id])
  })

  it('lunas massal membuat transaksi per sesi; Urungkan menghapusnya lagi', async () => {
    const base = { student: 'AB', topic: 'T', date: TODAY, start: null, hours: 1, fee: 85000, paid: false }
    const a = await saveSession(base)
    const b = await saveSession({ ...base, date: '2026-12-08' })
    const sessions = await db.tentirSessions.toArray()
    expect(sessions.map((x) => x.id).sort()).toEqual([a.id, b.id].sort())
    const prev = await setPaidMany(sessions, true)
    expect(prev).toHaveLength(2)
    expect(await db.transactions.count()).toBe(2)
    expect((await db.tentirSessions.toArray()).every((x) => x.paid)).toBe(true)
    // sesi yang sudah lunas dilewati
    expect(await setPaidMany(await db.tentirSessions.toArray(), true)).toHaveLength(0)
    await setPaidMany(prev, false)
    expect(await db.transactions.count()).toBe(0)
    expect((await db.tentirSessions.toArray()).some((x) => x.paid)).toBe(false)
  })
})
