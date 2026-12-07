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
