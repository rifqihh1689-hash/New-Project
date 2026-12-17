import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { setJaga, saveEvent } from './calendar'
import { saveCard } from './cards'
import { addTask } from './daily'
import { db } from './db'
import { saveNote } from './notes'
import { saveTransaction } from './money'
import { saveSession } from './tentir'
import { addProposal, approveMany, approveProposal, loadEditRefs, previewProposal, undoProposalEdits } from './proposals'
import { savePlanned } from './schedule'
import { loadRoles } from './structure'

beforeEach(resetDatabase)

const TODAY = '2026-12-13'

async function seed() {
  const ev = await saveEvent({ title: 'Seminar fraktur', date: '2026-12-15', start: '08.00', end: '10.00' })
  const task = await addTask({ title: 'Baca jurnal', date: '2026-12-14', roleId: '#role:orto' })
  const sesi = await savePlanned({ date: '2026-12-16', kind: 'beban', start: '16.30', minutes: 60, day: 'Atas' })
  await setJaga('2026-12-17', true)
  return { ev, task, sesi }
}

describe('ubah/hapus lewat usulan', () => {
  it('pratinjau menampilkan keadaan sebelum → sesudah; id tak dikenal dan jenis tanpa data terkini ditolak', async () => {
    const { ev } = await seed()
    const p = await addProposal('Geser seminar', [
      { jenis: 'ubah', objek: 'agenda', id: ev.id, tanggal: '2026-12-18', jam: '13.00', sampai: '' },
      { jenis: 'hapus', objek: 'tugas', id: 'tsk_tidak_ada' },
      { jenis: 'ubah', objek: 'jaga', tanggal: '2026-12-17' },
      { jenis: 'ubah', objek: 'agenda', id: ev.id },
    ])
    const rows = previewProposal(p, await loadRoles(), TODAY, undefined, await loadEditRefs())
    expect(rows[0].item).toMatchObject({ kind: 'ubah', target: 'agenda', changes: { date: '2026-12-18', start: '13.00', end: null } })
    expect(rows[1].error).toMatch(/tidak ditemukan/)
    expect(rows[2].error).toMatch(/Jaga tidak diubah/)
    expect(rows[3].error).toMatch(/Tidak ada yang diubah/)
    // Tanpa data terkini (mis. halaman Impor), ubah/hapus tidak diterima.
    expect(previewProposal(p, await loadRoles(), TODAY)[0].error).toMatch(/hanya bisa lewat usulan/)
  })

  it('tidak ada yang berubah sebelum disetujui; setelah disetujui data berubah, lalu Urungkan mengembalikan semuanya', async () => {
    const { ev, task, sesi } = await seed()
    const p = await addProposal('Rapikan minggu ini', [
      { jenis: 'ubah', objek: 'agenda', id: ev.id, judul: 'Seminar fraktur terbuka', jam: '13.00', sampai: '15.00' },
      { jenis: 'hapus', objek: 'tugas', id: task.id },
      { jenis: 'ubah', objek: 'sesi_latihan', id: sesi.id, tanggal: '2026-12-19', jam: '07.00' },
      { jenis: 'hapus', objek: 'jaga', tanggal: '2026-12-17' },
    ])
    expect(await db.tasks.count()).toBe(1)
    expect((await db.days.get('#day:2026-12-17'))?.type).toBe('jaga')

    const result = await approveProposal(p.id, TODAY)
    expect(result).toMatch(/2 data diubah/)
    expect(result).toMatch(/2 data dihapus/)
    expect(await db.events.get(ev.id)).toMatchObject({ title: 'Seminar fraktur terbuka', start: '13.00', end: '15.00', date: '2026-12-15' })
    expect(await db.tasks.count()).toBe(0)
    expect(await db.plannedWorkouts.get(sesi.id)).toBeUndefined()
    expect(await db.plannedWorkouts.get('#plw:2026-12-19:beban')).toMatchObject({ start: '07.00', minutes: 60, day: 'Atas' })
    expect((await db.days.get('#day:2026-12-17'))?.type ?? null).toBeNull()
    expect((await db.days.get('#day:2026-12-18'))?.type ?? null).toBeNull() // pasca-jaga ikut dikosongkan

    expect(await undoProposalEdits(p.id)).toBe(true)
    expect(await db.events.get(ev.id)).toMatchObject({ title: 'Seminar fraktur', start: '08.00', end: '10.00' })
    expect((await db.tasks.get(task.id))?.title).toBe('Baca jurnal')
    expect(await db.plannedWorkouts.get(sesi.id)).toMatchObject({ start: '16.30' })
    expect(await db.plannedWorkouts.get('#plw:2026-12-19:beban')).toBeUndefined()
    expect((await db.days.get('#day:2026-12-17'))?.type).toBe('jaga')
    expect((await db.days.get('#day:2026-12-18'))?.type).toBe('pasca')
    expect(await undoProposalEdits(p.id)).toBe(false) // hanya sekali
  })

  it('hanya item yang dipilih diterapkan; baris yang sudah terhapus di perangkat lain jadi galat, tidak diterapkan', async () => {
    const { ev, task } = await seed()
    const p = await addProposal('Hapus', [
      { jenis: 'hapus', objek: 'agenda', id: ev.id },
      { jenis: 'hapus', objek: 'tugas', id: task.id },
    ])
    await db.tasks.delete(task.id)
    const result = await approveProposal(p.id, TODAY, new Set([1]))
    expect(await db.events.get(ev.id)).toBeTruthy()
    expect(result).toBe('Tidak ada item yang diterapkan.')
    const rows = previewProposal(p, await loadRoles(), TODAY, undefined, await loadEditRefs())
    expect(rows[1].error).toMatch(/tidak ditemukan/)
  })

  it('ganti tanggal jaga dalam satu usulan: jaga baru ditulis, jaga lama dihapus', async () => {
    await seed()
    const p = await addProposal('Tukar jaga', [
      { jenis: 'hapus', objek: 'jaga', tanggal: '2026-12-17' },
      { jenis: 'jaga', tanggal: '2026-12-21' },
    ])
    await approveProposal(p.id, TODAY)
    expect((await db.days.get('#day:2026-12-17'))?.type ?? null).toBeNull()
    expect((await db.days.get('#day:2026-12-21'))?.type).toBe('jaga')
    expect((await db.days.get('#day:2026-12-22'))?.type).toBe('pasca')
  })

  it('kartu, catatan, transaksi, sesi tentir, dan habit: ubah/hapus lalu Urungkan', async () => {
    const card = await saveCard({ front: 'Depan', back: 'Belakang', system: 'Muskuloskeletal' }, TODAY)
    const note = await saveNote({ text: 'Catatan lama', roleId: null, color: null, pinned: false })
    const trx = await saveTransaction({ type: 'expense', amount: 50000, categoryId: '#cat:makan', date: '2026-12-10', note: 'makan' })
    const sesi = await saveSession({
      student: 'AB',
      topic: 'Fraktur',
      date: '2026-12-11',
      start: '16.00',
      hours: 1,
      fee: 85000,
      paid: true,
    })
    const trxId = (await db.tentirSessions.get(sesi.id))!.transactionId!
    const p = await addProposal('Rapikan data', [
      { jenis: 'ubah', objek: 'kartu', id: card.id, depan: 'Depan baru', sistem: '' },
      { jenis: 'ubah', objek: 'catatan', id: note.id, teks: 'Catatan baru', sematkan: 'ya' },
      { jenis: 'ubah', objek: 'transaksi', id: trx.id, jumlah: '75000', catatan: 'makan siang' },
      { jenis: 'ubah', objek: 'sesi_tentir', id: sesi.id, murid: 'cd', lunas: 'tidak' },
      { jenis: 'ubah', objek: 'habit', id: '#habit:pasca-walk', aktif: 'tidak' },
    ])
    const rows = previewProposal(p, await loadRoles(), TODAY, undefined, await loadEditRefs())
    expect(rows.map((r) => r.error)).toEqual([undefined, undefined, undefined, undefined, undefined])
    await approveProposal(p.id, TODAY)
    expect(await db.flashcards.get(card.id)).toMatchObject({ front: 'Depan baru', back: 'Belakang', system: undefined })
    expect(await db.notes.get(note.id)).toMatchObject({ text: 'Catatan baru', pinned: true })
    expect(await db.transactions.get(trx.id)).toMatchObject({ amount: 75000, note: 'makan siang', type: 'expense' })
    expect(await db.tentirSessions.get(sesi.id)).toMatchObject({ student: 'CD', paid: false, transactionId: null })
    expect(await db.transactions.get(trxId)).toBeUndefined()
    expect((await db.habits.get('#habit:pasca-walk'))?.active).toBe(false)

    expect(await undoProposalEdits(p.id)).toBe(true)
    expect(await db.flashcards.get(card.id)).toMatchObject({ front: 'Depan', system: 'Muskuloskeletal' })
    expect(await db.notes.get(note.id)).toMatchObject({ text: 'Catatan lama', pinned: false })
    expect(await db.transactions.get(trx.id)).toMatchObject({ amount: 50000, note: 'makan' })
    expect(await db.tentirSessions.get(sesi.id)).toMatchObject({ student: 'AB', paid: true, transactionId: trxId })
    expect(await db.transactions.get(trxId)).toMatchObject({ amount: 85000 })
    expect(await db.habits.get('#habit:pasca-walk')).toBeUndefined() // kembali ke bawaan
  })

  it('hapus kartu/catatan/transaksi/sesi tentir bisa diurungkan; yang dilindungi ditolak saat pratinjau', async () => {
    const card = await saveCard({ front: 'Depan', back: 'Belakang' }, TODAY)
    const withImg = await saveCard({ front: 'Gambar', back: 'EKG' }, TODAY)
    await db.flashcards.update(withImg.id, { frontImage: new Blob(['x'], { type: 'image/png' }) })
    const note = await saveNote({ text: 'Hapus aku', roleId: null, color: null, pinned: false })
    const sesi = await saveSession({ student: 'AB', topic: '', date: '2026-12-11', start: null, hours: 1, fee: 85000, paid: true })
    const trxId = (await db.tentirSessions.get(sesi.id))!.transactionId!
    const p = await addProposal('Bersih-bersih', [
      { jenis: 'hapus', objek: 'kartu', id: card.id },
      { jenis: 'hapus', objek: 'kartu', id: withImg.id },
      { jenis: 'hapus', objek: 'catatan', id: note.id },
      { jenis: 'hapus', objek: 'sesi_tentir', id: sesi.id },
      { jenis: 'hapus', objek: 'transaksi', id: trxId },
      { jenis: 'hapus', objek: 'habit', id: '#habit:pasca-walk' },
      { jenis: 'ubah', objek: 'sesi_tentir', id: sesi.id, murid: 'Budi Santoso' },
    ])
    const rows = previewProposal(p, await loadRoles(), TODAY, undefined, await loadEditRefs())
    expect(rows.map((r) => !!r.error)).toEqual([false, true, false, false, true, true, true])
    await approveProposal(p.id, TODAY)
    expect(await db.flashcards.get(card.id)).toBeUndefined()
    expect(await db.flashcards.get(withImg.id)).toBeDefined()
    expect(await db.notes.count()).toBe(0)
    expect(await db.tentirSessions.count()).toBe(0)
    expect(await db.transactions.count()).toBe(0)
    expect(await undoProposalEdits(p.id)).toBe(true)
    expect(await db.flashcards.get(card.id)).toMatchObject({ front: 'Depan' })
    expect(await db.notes.get(note.id)).toMatchObject({ text: 'Hapus aku' })
    expect(await db.tentirSessions.get(sesi.id)).toBeDefined()
    expect(await db.transactions.get(trxId)).toMatchObject({ amount: 85000 })
  })

  it('ubah tugas: beri jam, lalu kosongkan', async () => {
    const task = await addTask({ title: 'Soal 40', date: '2026-12-14', roleId: '#role:ukmppd' })
    const beri = await addProposal('Beri jam', [{ jenis: 'ubah', objek: 'tugas', id: task.id, jam: '20.00', sampai: '21.00' }])
    await approveMany([beri.id], TODAY)
    expect(await db.tasks.get(task.id)).toMatchObject({ start: '20.00', end: '21.00' })
    const hapusJam = await addProposal('Tanpa jam', [{ jenis: 'ubah', objek: 'tugas', id: task.id, jam: '' }])
    await approveMany([hapusJam.id], TODAY)
    expect(await db.tasks.get(task.id)).toMatchObject({ start: null, end: null })
  })

  it('persetujuan massal melewati usulan yang berisi hapus', async () => {
    const task = await addTask({ title: 'Baca jurnal', date: '2026-12-14', roleId: '#role:orto' })
    const aman = await addProposal('Aman', [{ jenis: 'ubah', objek: 'tugas', id: task.id, judul: 'Baca jurnal 2' }])
    const hapus = await addProposal('Hapus', [{ jenis: 'hapus', objek: 'tugas', id: task.id }])
    expect(await approveMany([aman.id, hapus.id], TODAY)).toEqual({ done: 1, failed: 0, review: 1 })
    expect((await db.tasks.get(task.id))?.title).toBe('Baca jurnal 2')
    expect((await db.proposals.get(hapus.id))?.status).toBe('menunggu')
  })
})
