import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { setJaga, saveEvent } from './calendar'
import { addTask } from './daily'
import { db } from './db'
import { addProposal, approveProposal, loadEditRefs, previewProposal, undoProposalEdits } from './proposals'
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
})
