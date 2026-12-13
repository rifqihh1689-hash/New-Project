import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { parseImport } from '../domain/importer'
import { db } from './db'
import { addTask } from './daily'
import { saveEvent, setJaga } from './calendar'
import { saveCard } from './cards'
import { savePlanned } from './schedule'
import { saveSession } from './tentir'
import { saveTransaction } from './money'
import { takeAmendUndo } from './amend'
import { addProposal, approveMany, approveProposal, loadProposals } from './proposals'

beforeEach(resetDatabase)
const TODAY = '2026-12-09'
const ctx = { roles: [{ id: '#role:koas', name: 'Koas' }], today: TODAY }

describe('parse ubah / hapus', () => {
  it('ubah membaca kolom yang disebut saja; hapus butuh tabel & id', () => {
    const rows = parseImport(
      JSON.stringify([
        { jenis: 'ubah', tabel: 'tugas', id: 'a', tanggal: '2026-12-12', penting: true },
        { jenis: 'hapus', tabel: 'agenda', id: 'b' },
        { jenis: 'ubah', tabel: 'agenda', id: 'b', jam: '' },
      ]),
      ctx,
    )
    expect(rows[0].item).toEqual({ kind: 'ubah', table: 'tugas', id: 'a', changes: { date: '2026-12-12', important: true } })
    expect(rows[1].item).toEqual({ kind: 'hapus', table: 'agenda', id: 'b' })
    expect(rows[2].item).toMatchObject({ changes: { start: null } })
  })
  it('galat: tabel/id kosong, tanpa perubahan, habit tak bisa dihapus, murid bukan inisial', () => {
    const bad = (o: object) => parseImport(JSON.stringify([o]), ctx)[0].error ?? ''
    expect(bad({ jenis: 'hapus', tabel: 'ngawur', id: 'a' })).toMatch(/tidak dikenali/)
    expect(bad({ jenis: 'hapus', tabel: 'tugas' })).toMatch(/id/)
    expect(bad({ jenis: 'ubah', tabel: 'tugas', id: 'a' })).toMatch(/Tidak ada yang diubah/)
    expect(bad({ jenis: 'hapus', tabel: 'habit', id: 'a' })).toMatch(/tidak bisa dihapus/)
    expect(bad({ jenis: 'ubah', tabel: 'sesi_tentir', id: 'a', murid: 'Budi Santoso' })).toMatch(/inisial/)
  })
})

describe('menyetujui usulan ubah / hapus', () => {
  it('tugas: ubah + hapus lalu Urungkan memulihkan keduanya', async () => {
    const a = await addTask({ title: 'Baca jurnal', date: TODAY })
    const b = await addTask({ title: 'Cuci baju', date: TODAY })
    const p = await addProposal('Rapikan', [
      { jenis: 'ubah', tabel: 'tugas', id: a.id, tanggal: '2026-12-11', tuntas: true },
      { jenis: 'hapus', tabel: 'tugas', id: b.id },
    ])
    const text = await approveProposal(p.id, TODAY)
    expect(text).toMatch(/1 item diubah, 1 item dihapus/)
    expect(await db.tasks.get(b.id)).toBeUndefined()
    expect(await db.tasks.get(a.id)).toMatchObject({ date: '2026-12-11', done: true })
    const undo = takeAmendUndo()
    expect(undo).not.toBeNull()
    await undo!()
    expect(await db.tasks.get(b.id)).toBeDefined()
    expect(await db.tasks.get(a.id)).toMatchObject({ date: TODAY, done: false })
  })

  it('baris yang sudah tidak ada dilewati, bukan menggagalkan', async () => {
    const a = await addTask({ title: 'Satu', date: TODAY })
    const p = await addProposal('x', [
      { jenis: 'hapus', tabel: 'tugas', id: 'hilang' },
      { jenis: 'ubah', tabel: 'tugas', id: a.id, judul: 'Satu (revisi)' },
    ])
    const text = await approveProposal(p.id, TODAY)
    expect(text).toMatch(/1 item diubah/)
    expect(text).toMatch(/dilewati: .*sudah tidak ada/)
    expect((await db.tasks.get(a.id))?.title).toBe('Satu (revisi)')
  })

  it('agenda, kartu, sesi latihan (pindah tanggal), tanpa mengganggu yang lain; undo menghapus id baru', async () => {
    const ev = await saveEvent({ title: 'Seminar', date: '2026-12-10', start: '08.00' })
    const card = await saveCard({ front: 'Q', back: 'A' }, TODAY)
    const plan = await savePlanned({ date: '2026-12-10', kind: 'beban', start: '16.30', minutes: 60 })
    const p = await addProposal('Ubah beberapa', [
      { jenis: 'ubah', tabel: 'agenda', id: ev.id, tanggal: '2026-12-14', jam: '09.00' },
      { jenis: 'ubah', tabel: 'kartu', id: card.id, belakang: 'A (lengkap)', sistem: 'Kardiovaskular' },
      { jenis: 'ubah', tabel: 'sesi_latihan', id: plan.id, tanggal: '2026-12-11' },
    ])
    await approveProposal(p.id, TODAY)
    expect(await db.events.get(ev.id)).toMatchObject({ date: '2026-12-14', start: '09.00' })
    expect(await db.flashcards.get(card.id)).toMatchObject({ back: 'A (lengkap)', system: 'Kardiovaskular' })
    expect(await db.plannedWorkouts.get(plan.id)).toBeUndefined()
    expect((await db.plannedWorkouts.toArray()).map((x) => x.date)).toEqual(['2026-12-11'])
    await takeAmendUndo()!()
    expect((await db.plannedWorkouts.toArray()).map((x) => x.date)).toEqual(['2026-12-10'])
    expect(await db.events.get(ev.id)).toMatchObject({ date: '2026-12-10', start: '08.00' })
    expect((await db.flashcards.get(card.id))?.back).toBe('A')
  })

  it('transaksi dari tentir dilewati; sesi tentir lunas membuat transaksi dan undo menghapusnya', async () => {
    const s = await saveSession({ student: 'AB', topic: 'T', date: TODAY, start: null, hours: 1, fee: 85000, paid: false })
    const free = await saveTransaction({ type: 'expense', amount: 1000, categoryId: '#cat:makan', date: TODAY, note: 'x' })
    const p = await addProposal('Tentir', [{ jenis: 'ubah', tabel: 'sesi_tentir', id: s.id, lunas: true }])
    await approveProposal(p.id, TODAY)
    expect(await db.transactions.count()).toBe(2)
    const tentirTx = (await db.transactions.toArray()).find((t) => t.tentirSessionId)!
    const p2 = await addProposal('Hapus tx', [
      { jenis: 'hapus', tabel: 'transaksi', id: tentirTx.id },
      { jenis: 'hapus', tabel: 'transaksi', id: free.id },
    ])
    const text = await approveProposal(p2.id, TODAY)
    expect(text).toMatch(/1 item dihapus/)
    expect(text).toMatch(/dari sesi tentir/)
    expect(await db.transactions.get(tentirTx.id)).toBeDefined()
    await takeAmendUndo()!()
    expect(await db.transactions.get(free.id)).toBeDefined()
  })

  it('persetujuan massal tidak menyetujui usulan yang berisi hapus', async () => {
    const a = await addTask({ title: 'Satu', date: TODAY })
    const del = await addProposal('Hapus', [{ jenis: 'hapus', tabel: 'tugas', id: a.id }])
    const ok = await addProposal('Tambah', [{ jenis: 'tugas', judul: 'Baru', tanggal: TODAY }])
    expect(await approveMany([del.id, ok.id], TODAY)).toEqual({ done: 1, failed: 0, review: 1 })
    expect(await db.tasks.get(a.id)).toBeDefined()
    expect((await loadProposals()).find((x) => x.id === del.id)?.status).toBe('menunggu')
  })

  it('jaga: hapus mengembalikan hari bertipe jaga; Urungkan memulihkannya', async () => {
    await setJaga('2026-12-14', true)
    expect((await db.days.get('#day:2026-12-14'))?.type).toBe('jaga')
    const p = await addProposal('Batal jaga', [{ jenis: 'hapus', tabel: 'jaga', id: '2026-12-14' }])
    await approveProposal(p.id, TODAY)
    expect((await db.days.get('#day:2026-12-14'))?.type).not.toBe('jaga')
    await takeAmendUndo()!()
    expect((await db.days.get('#day:2026-12-14'))?.type).toBe('jaga')
    const bad = await addProposal('Bukan jaga', [{ jenis: 'hapus', tabel: 'jaga', id: '2026-12-20' }])
    expect(await approveProposal(bad.id, TODAY)).toMatch(/sudah tidak ada/)
  })
})
