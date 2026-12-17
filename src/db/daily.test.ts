import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { db } from './db'
import {
  addHabitMinutes,
  autoFillDayTypes,
  addTask,
  loadAllResults,
  loadDaySnapshot,
  freezeLockedDays,
  moveUndoneToTomorrow,
  PatientIdentityError,
  setDayType,
  setHabitDone,
  setSleep,
  toggleSubtask,
  toggleTask,
  updateTask,
} from './daily'
import { DEFAULT_ROLES } from './defaults'
import { loadRoles, saveChapter, saveRole } from './structure'

const TODAY = '2026-11-05'

beforeEach(resetDatabase)

describe('hari & tugas', () => {
  it('satu baris per tanggal dengan ID privat deterministik', async () => {
    await setDayType(TODAY, 'stase')
    await setSleep(TODAY, 5.5, 0.5)
    const days = await db.days.toArray()
    expect(days).toHaveLength(1)
    expect(days[0]).toMatchObject({ id: '#day:2026-11-05', type: 'stase', sleepNight: 5.5, nap: 0.5 })
  })

  it('pasca-jaga memindahkan tugas non-pemulihan yang belum selesai ke besok', async () => {
    const study = await addTask({ title: '40 soal muskuloskeletal', roleId: '#role:ukmppd', date: TODAY })
    const walk = await addTask({ title: 'Jalan 20 menit', roleId: '#role:pulih', date: TODAY })
    const done = await addTask({ title: 'Laporan pagi', roleId: '#role:koas', date: TODAY })
    await toggleTask(done)
    const moved = await setDayType(TODAY, 'pasca')
    expect(moved).toEqual([study.id])
    expect((await db.tasks.get(study.id))?.date).toBe('2026-11-06')
    expect((await db.tasks.get(walk.id))?.date).toBe(TODAY)
    expect((await db.tasks.get(done.id))?.date).toBe(TODAY)
  })

  it('menolak teks yang mirip identitas pasien', async () => {
    await expect(addTask({ title: 'FU Tn. Budi bed 3', date: TODAY })).rejects.toBeInstanceOf(PatientIdentityError)
    await expect(addTask({ title: 'Cek lab RM 1234567', date: TODAY })).rejects.toBeInstanceOf(PatientIdentityError)
    expect(await db.tasks.count()).toBe(0)
  })

  it('tutup hari memindahkan sisa tugas ke besok', async () => {
    await addTask({ title: 'A', date: TODAY })
    const b = await addTask({ title: 'B', date: TODAY })
    await toggleTask(b)
    const ids = await moveUndoneToTomorrow(TODAY)
    expect(ids).toHaveLength(1)
    expect(await db.tasks.where('date').equals('2026-11-06').count()).toBe(1)
  })
})

describe('tugas berjam', () => {
  it('jam dirapikan; jam selesai yang tidak lebih lambat dibuang; kosongkan jam mulai → jam selesai ikut kosong', async () => {
    const t = await addTask({ title: 'Soal 40', date: '2026-11-09', start: '2000', end: '2030' })
    expect(await db.tasks.get(t.id)).toMatchObject({ start: '20.00', end: '20.30' })
    await updateTask(t.id, { end: '19.00' })
    expect(await db.tasks.get(t.id)).toMatchObject({ start: '20.00', end: null })
    await updateTask(t.id, { end: '21.00' })
    await updateTask(t.id, { start: null })
    expect(await db.tasks.get(t.id)).toMatchObject({ start: null, end: null })
    const plain = await addTask({ title: 'Bayar kos', date: '2026-11-09' })
    expect(await db.tasks.get(plain.id)).toMatchObject({ start: null, end: null })
  })
})

describe('XP dari database', () => {
  it('menghitung tugas + habit otomatis dengan pengali tidur', async () => {
    await setDayType(TODAY, 'stase')
    await setSleep(TODAY, 5.5, 1) // total 6,5 j → ×1,2 dan habit tidur ≥6 j selesai
    const t = await addTask({ title: '40 soal', roleId: '#role:ukmppd', date: TODAY, size: 'besar' })
    await toggleTask(t)
    const snap = await loadDaySnapshot(TODAY, TODAY)
    // 20 (tugas besar) + 10 (habit tidur) = 30 × 1,2 = 36
    expect(snap.result.xp).toBe(36)
    expect(snap.result.total).toBe(3) // tugas + habit tidur + habit berhenti kerja
    expect(snap.result.pass).toBe(true)
  })

  it('pasca-jaga hanya sah setelah jaga', async () => {
    await setDayType('2026-11-04', 'jaga')
    await setDayType(TODAY, 'pasca')
    await setHabitDone('#habit:pasca-rest', TODAY, true)
    const snap = await loadDaySnapshot(TODAY, TODAY)
    expect(snap.result.effType).toBe('pasca')
    expect(snap.result.xp).toBe(33) // 100 × 1/3
  })

  it('hari lama dibekukan dan tidak berubah walau datanya diedit', async () => {
    const old = '2026-11-01'
    await setDayType(old, 'libur')
    await setSleep(old, 7, 0)
    await setHabitDone('#habit:workend', old, true)
    const frozen = await freezeLockedDays(TODAY)
    expect(frozen).toBe(1)
    const before = (await db.days.get('#day:2026-11-01'))!.frozen!
    await setSleep(old, 3, 0)
    const { results } = await loadAllResults(TODAY)
    expect(results.get(old)).toEqual(before)
  })
})

describe('quest mingguan', () => {
  it('XP hanya di hari pertama selesai minggu itu; hari lain menampilkan tanggal selesainya', async () => {
    await db.habits.put({
      id: 'hab_post',
      name: '1 post edukasi',
      roleId: '#role:orto',
      size: 'besar',
      dayTypes: ['stase', 'libur'],
      weekdays: [],
      minutes: null,
      kind: 'normal',
      active: true,
      order: 90,
      freq: 'weekly',
      createdAt: 0,
      updatedAt: 0,
    })
    const tue = '2026-11-03'
    await setDayType(tue, 'stase')
    await setDayType(TODAY, 'stase')
    const before = await loadDaySnapshot(tue, TODAY)
    await setHabitDone('hab_post', tue, true)
    const done = await loadDaySnapshot(tue, TODAY)
    expect(done.result.base - before.result.base).toBe(20)
    expect(done.result.total).toBe(before.result.total) // tidak masuk penyebut lolos

    await setHabitDone('hab_post', TODAY, true) // dicentang lagi hari Kamis: tidak dapat XP kedua
    const thu = await loadDaySnapshot(TODAY, TODAY)
    expect(thu.rows.find((r) => r.id === 'hab_post')).toMatchObject({ weekly: true, done: false, doneOn: tue })
    expect(thu.result.base).toBe(0)

    // Minggu berikutnya mulai dari nol.
    const nextMon = '2026-11-09'
    await setDayType(nextMon, 'libur')
    expect((await loadDaySnapshot(nextMon, nextMon)).rows.find((r) => r.id === 'hab_post')).toMatchObject({ done: false, doneOn: null })
    const { results } = await loadAllResults(TODAY)
    expect(results.get(tue)?.base).toBe(done.result.base)
  })
})

describe('bawaan tanpa isi awal', () => {
  it('peran bawaan muncul tanpa ditulis ke database, perubahan disimpan dengan ID yang sama', async () => {
    expect(await db.lifeRoles.count()).toBe(0)
    expect((await loadRoles()).map((r) => r.name)).toEqual(DEFAULT_ROLES.map((r) => r.name))
    await saveRole({ ...DEFAULT_ROLES[0], name: 'Internsip', archived: false })
    const roles = await loadRoles()
    expect(roles).toHaveLength(DEFAULT_ROLES.length)
    expect(roles[0]).toMatchObject({ id: '#role:koas', name: 'Internsip' })
  })
})

describe('habit bermenit', () => {
  it('menit menumpuk dan centang menyimpan menit', async () => {
    const habit = { id: 'hab_x', minutes: 45 }
    await addHabitMinutes(habit, TODAY, 30)
    expect(await db.habitLogs.get('#hl:hab_x:2026-11-05')).toMatchObject({ minutes: 30, done: false })
    await addHabitMinutes(habit, TODAY, 15)
    expect(await db.habitLogs.get('#hl:hab_x:2026-11-05')).toMatchObject({ minutes: 45, done: true })
    await setHabitDone('hab_x', TODAY, false)
    expect(await db.habitLogs.get('#hl:hab_x:2026-11-05')).toMatchObject({ minutes: 45, done: false })
  })
})

describe('subtugas', () => {
  it('disimpan rapi, dicentang tanpa editor, dan dicek identitas pasien', async () => {
    const t = await addTask({ title: 'Siapkan materi tentir', date: TODAY })
    await updateTask(t.id, {
      subtasks: [
        { id: 's1', title: '  Ringkasan fraktur ', done: false },
        { id: 's2', title: '   ', done: false },
      ],
    })
    let saved = (await db.tasks.get(t.id))!
    expect(saved.subtasks).toEqual([{ id: 's1', title: 'Ringkasan fraktur', done: false }])
    await toggleSubtask(saved, 's1')
    saved = (await db.tasks.get(t.id))!
    expect(saved.subtasks[0].done).toBe(true)
    await expect(updateTask(t.id, { subtasks: [{ id: 's3', title: 'Cek lab Ny. Siti', done: false }] })).rejects.toBeInstanceOf(
      PatientIdentityError,
    )
  })
})

describe('tipe hari otomatis', () => {
  // Kamis 3 Des 2026 sebagai "hari ini": bawaan jendela isi mundur 1 hari = Rabu 2 – Kamis 3 Des.
  const now = '2026-12-03'
  const chapter = {
    id: 'ch_tht',
    name: 'THT',
    start: '2026-11-23',
    end: '2026-12-20',
    weight: 'ringan' as const,
    masuk: '08.00',
    pulang: '15.00',
    createdAt: 1,
    updatedAt: 1,
  }
  const typeOf = async (d: string) => (await db.days.get(`#day:${d}`))?.type ?? null

  it('mengisi stase di hari kerja selama ada stase berjalan, dan menandainya otomatis', async () => {
    await saveChapter(chapter)
    const filled = await autoFillDayTypes(now)
    expect(filled).toEqual(['2026-12-02', '2026-12-03'])
    expect(await typeOf('2026-12-03')).toBe('stase')
    expect((await db.days.get('#day:2026-12-03'))?.typeAuto).toBe(true)
  })

  it('tidak mengisi tanpa stase, di Sabtu, atau setelah dipilih/dibatalkan sendiri; Minggu → libur', async () => {
    expect(await autoFillDayTypes(now)).toEqual([]) // tanpa stase berjalan
    await saveChapter(chapter)
    await setDayType('2026-12-02', 'jaga') // pilihan sendiri tidak ditimpa
    await setDayType('2026-12-03', 'stase')
    await setDayType('2026-12-03', null) // dibatalkan sendiri: tidak diisi lagi
    await autoFillDayTypes(now)
    expect(await typeOf('2026-12-02')).toBe('jaga')
    expect(await typeOf('2026-12-03')).toBeNull()
    // Sabtu 5 & Minggu 6 Des.
    await autoFillDayTypes('2026-12-05')
    expect(await typeOf('2026-12-05')).toBeNull()
    await autoFillDayTypes('2026-12-06')
    expect(await typeOf('2026-12-06')).toBe('libur')
  })

  it('aman diulang', async () => {
    await saveChapter(chapter)
    await autoFillDayTypes(now)
    expect(await autoFillDayTypes(now)).toEqual([])
  })
})
