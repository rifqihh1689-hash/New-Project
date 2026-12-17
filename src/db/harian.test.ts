import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { privateId } from '../lib/id'
import { db } from './db'
import { setHabitDone, setSleep } from './daily'
import { matchName } from './harian'
import { addProposal, autoApplyProposals, undoAutoProposal } from './proposals'
import { loadHabits, loadMutabaah } from './structure'

beforeEach(resetDatabase)

const D = '2026-12-07'

describe('catatan harian dari Claude', () => {
  it('cocok nama: persis, lalu satu-satunya yang mengandung', () => {
    const list = [{ name: 'Blok belajar 45 mnt' }, { name: 'Qailulah 60 menit (14.30)' }, { name: 'Lari easy' }, { name: 'Lari kualitas' }]
    expect(matchName('blok belajar', list)?.name).toBe('Blok belajar 45 mnt')
    expect(matchName('Qailulah', list)?.name).toBe('Qailulah 60 menit (14.30)')
    expect(matchName('lari', list)).toBeNull()
  })

  it('diterapkan otomatis tanpa persetujuan, lalu bisa diurungkan ke keadaan semula', async () => {
    await setSleep(D, 4, 0)
    const habit = (await loadHabits()).find((h) => h.active && h.kind === 'normal')!
    const mut = (await loadMutabaah())[0]
    const p = await addProposal('Catatan', [
      { jenis: 'harian', tanggal: D, tidur: '5,5', qailulah: '1 jam', habit: [habit.name], mutabaah: [mut.name], mood: 'berat' },
    ])
    await db.proposals.update(p.id, { auto: true })

    expect(await autoApplyProposals(D)).toBe(1)
    const day = await db.days.get(privateId.day(D))
    expect(day).toMatchObject({ sleepNight: 5.5, nap: 1, mood: 1 })
    expect((await db.habitLogs.get(privateId.habitLog(habit.id, D)))?.done).toBe(true)
    expect((await db.mutabaahLogs.get(privateId.mutabaahLog(mut.id, D)))?.done).toBe(true)
    expect((await db.proposals.get(p.id))?.status).toBe('disetujui')
    expect(await autoApplyProposals(D)).toBe(0) // tidak diterapkan dua kali

    await undoAutoProposal(p.id)
    expect(await db.days.get(privateId.day(D))).toMatchObject({ sleepNight: 4, nap: 0 })
    expect((await db.days.get(privateId.day(D)))?.mood).toBeUndefined()
    expect(await db.habitLogs.get(privateId.habitLog(habit.id, D))).toBeUndefined()
    expect(await db.mutabaahLogs.get(privateId.mutabaahLog(mut.id, D))).toBeUndefined()
    expect((await db.proposals.get(p.id))?.undone).toBe(true)
  })

  it('usulan biasa tidak diterapkan otomatis; log yang sudah ada sebelumnya tetap setelah diurungkan', async () => {
    const habit = (await loadHabits()).find((h) => h.active && h.kind === 'normal')!
    await setHabitDone(habit.id, D, true)
    await addProposal('Biasa', [{ jenis: 'harian', tanggal: D, mood: 'baik' }])
    expect(await autoApplyProposals(D)).toBe(0)
    const p = await addProposal('Auto', [{ jenis: 'harian', tanggal: D, mood: 'baik' }])
    await db.proposals.update(p.id, { auto: true })
    await autoApplyProposals(D)
    await undoAutoProposal(p.id)
    expect((await db.habitLogs.get(privateId.habitLog(habit.id, D)))?.done).toBe(true)
  })
})

describe('catat lewat chat: jam, tugas, latihan', () => {
  it('jam checkpoint, tugas selesai, lari, dan beban tercatat; diurungkan kembali seperti semula', async () => {
    const { addTask, setMarks } = await import('./daily')
    await setMarks('2026-12-06', { tidur: '23.10' })
    const soal = await addTask({ title: 'Soal 40 bank UKMPPD', date: D, roleId: '#role:ukmppd' })
    const kos = await addTask({ title: 'Bayar kos', date: D, roleId: '#role:uang' })
    const p = await addProposal('Catatan', [
      {
        jenis: 'harian',
        tanggal: D,
        bangun: '03.55',
        pulang: '15.20',
        tentir_selesai: '2100',
        tugas_selesai: ['soal 40', 'Laporan jaga'],
        lari: '3 km 21:40 santai',
        beban: 'bench press 60 kg 5 reps 3 set, squat 80 kg 5 reps 3 set',
        hari_program: 'Atas',
      },
    ])
    await db.proposals.update(p.id, { auto: true })
    await autoApplyProposals(D)

    const day = await db.days.get(privateId.day(D))
    expect(day?.marks).toEqual({ bangun: '03.55', pulang: '15.20', tentirSelesai: '21.00' })
    expect(day?.sleepNight).toBe(4.75) // 23.10 → 03.55, dibulatkan 15 menit
    expect((await db.tasks.get(soal.id))?.done).toBe(true)
    expect((await db.tasks.get(kos.id))?.done).toBe(false)
    expect((await db.proposals.get(p.id))?.result).toMatch(/tidak dikenali: Laporan jaga/)
    const workouts = await db.workouts.where('date').equals(D).toArray()
    expect(workouts.find((w) => w.kind === 'lari')?.run).toEqual({ km: 3, sec: 1300, type: 'easy' })
    const beban = workouts.find((w) => w.kind === 'beban')!
    expect(beban.day).toBe('Atas')
    expect(beban.entries.map((e) => e.sets.length)).toEqual([3, 3])
    expect(beban.entries[0].sets[0]).toEqual({ kg: 60, reps: 5 })

    await undoAutoProposal(p.id)
    expect((await db.days.get(privateId.day(D)))?.marks).toBeUndefined()
    expect((await db.tasks.get(soal.id))?.done).toBe(false)
    expect(await db.workouts.where('date').equals(D).count()).toBe(0)
  })

  it('latihan yang sama dikirim dua kali tidak tercatat dua kali', async () => {
    for (const n of [1, 2]) {
      const p = await addProposal(`Lari ${n}`, [{ jenis: 'harian', tanggal: D, lari: '5 km 32 menit' }])
      await db.proposals.update(p.id, { auto: true })
      await autoApplyProposals(D)
    }
    expect(await db.workouts.where('date').equals(D).count()).toBe(1)
  })
})
