import { describe, expect, it } from 'vitest'
import { DEFAULT_RITME } from '../db/defaults'
import { chapterWithMarks, clockNow, nearestSession, proposeAfterStase, sleepHoursFromMarks } from './checkpoint'
import { effectiveRitme } from './ritme'
import type { PlannedWorkout } from '../types'

const chapter = { name: 'Bedah', masuk: '06.00', pulang: '14.00' }
const ritmeFor = (pulang?: string) =>
  effectiveRitme('stase', DEFAULT_RITME, chapterWithMarks(chapter, 'stase', pulang ? { pulang } : undefined))
const plan = (start: string, minutes = 60): PlannedWorkout =>
  ({ id: '#plw:2026-12-16:beban', date: '2026-12-16', kind: 'beban', day: 'Atas', start, minutes, source: 'manual' }) as PlannedWorkout
const base = { type: 'stase' as const, sessions: [], events: [], bedtime: '21.30' }

describe('jam pulang nyata', () => {
  it('menggeser qailulah & blok belajar lewat ritme yang ada; hari bukan stase tak berubah', () => {
    const t = (r: ReturnType<typeof ritmeFor>, title: string) => r.find((s) => s.title.startsWith(title))?.time
    expect(t(ritmeFor(), 'Qailulah')).toBe('14.30')
    expect(t(ritmeFor('15.00'), 'Qailulah')).toBe('15.30')
    expect(t(ritmeFor('15.00'), 'Blok belajar')).toBe('17.00')
    expect(ritmeFor('15.00').find((s) => s.work)?.until).toBe('15.00')
    expect(chapterWithMarks(chapter, 'jaga', { pulang: '15.00' })).toBe(chapter)
    expect(chapterWithMarks(null, 'stase', { pulang: '15.00' })).toMatchObject({ pulang: '15.00' })
  })

  it('jam sekarang WIB', () => {
    expect(clockNow(Date.UTC(2026, 11, 16, 3, 5))).toBe('10.05')
  })
})

describe('usulan setelah selesai stase', () => {
  it('latihan dipindah ke jam yang muat; qailulah & blok belajar sudah ikut, tanpa peringatan bila longgar', () => {
    const r = proposeAfterStase({ ...base, pulang: '15.00', before: ritmeFor(), after: ritmeFor('15.00'), planned: plan('14.00') })
    const byKey = Object.fromEntries(r.items.map((i) => [i.key, i]))
    expect(byKey.qailulah).toMatchObject({ from: '14.30', to: '15.30', needsApply: false })
    expect(byKey.belajar).toMatchObject({ from: '16.00', to: '17.00' })
    // 14.00 sebelum pulang → dicari setelah pulang+30, di luar qailulah (15.30–16.30) & belajar (17.00–18.00)
    expect(byKey.latihan.needsApply).toBe(true)
    expect(byKey.latihan.to).toBe('18.00')
    expect(r.warnings).toEqual([])
  })

  it('jam latihan yang sudah muat dibiarkan', () => {
    const r = proposeAfterStase({ ...base, pulang: '14.00', before: ritmeFor(), after: ritmeFor('14.00'), planned: plan('18.00') })
    expect(r.items.find((i) => i.key === 'latihan')).toMatchObject({ to: '18.00', needsApply: false })
  })

  it('tidak pernah melewati jam tidur paling lambat: latihan tak muat → peringatan, jam tidak digeser', () => {
    const r = proposeAfterStase({
      ...base,
      pulang: '19.30',
      bedtime: '21.00',
      before: ritmeFor(),
      after: ritmeFor('19.30'),
      planned: plan('16.00', 90),
    })
    const l = r.items.find((i) => i.key === 'latihan')!
    expect(l).toMatchObject({ to: '16.00', needsApply: false })
    expect(l.warn).toMatch(/Tidak ada jam yang muat/)
    expect(r.warnings.some((w) => w.startsWith('Latihan'))).toBe(true)
  })

  it('bentrok dengan tentir jadi peringatan, bukan geseran', () => {
    const r = proposeAfterStase({
      ...base,
      pulang: '16.30',
      before: ritmeFor(),
      after: ritmeFor('16.30'),
      sessions: [{ date: '2026-12-16', start: '17.30', hours: 2, student: 'AB' }],
      planned: null,
    })
    expect(r.items.find((i) => i.key === 'belajar')?.warn).toMatch(/Tentir AB 17\.30/)
  })

  it('tidak ada usulan latihan di hari jaga atau pasca-jaga', () => {
    for (const type of ['jaga', 'pasca'] as const) {
      const r = proposeAfterStase({ ...base, type, pulang: '15.00', before: ritmeFor(), after: ritmeFor('15.00'), planned: plan('16.00') })
      expect(r.items.some((i) => i.key === 'latihan')).toBe(false)
    }
  })
})

describe('jam tidur dari dua ketukan', () => {
  it('tidur malam → bangun pagi hari berikutnya', () => {
    expect(sleepHoursFromMarks('22.40', '04.05', false)).toBe(5.5)
    expect(sleepHoursFromMarks('23.50', '03.45', false)).toBe(4)
  })
  it('tidur lewat tengah malam (masih hari Levelo yang sama) lalu bangun di hari berikutnya', () => {
    expect(sleepHoursFromMarks('00.30', '05.00', false)).toBe(4.5)
  })
  it('bangun sebelum 03.00 di hari Levelo yang sama', () => {
    expect(sleepHoursFromMarks('22.00', '02.30', true)).toBe(4.5)
  })
  it('menolak yang tak masuk akal', () => {
    expect(sleepHoursFromMarks('xx', '04.00', false)).toBeNull()
    expect(sleepHoursFromMarks('04.00', '04.00', true)).toBeNull()
  })
})

describe('sesi tentir terdekat yang belum lewat', () => {
  const s = (start: string | null, hours = 2) => ({ start, hours })
  it('memilih yang belum selesai; semua lewat → yang terakhir; tanpa jam → dianggap belum lewat', () => {
    const a = s('16.00')
    const b = s('19.00')
    expect(nearestSession([b, a], 17 * 60)).toBe(a) // a selesai 18.00 → masih berjalan
    expect(nearestSession([b, a], 18 * 60 + 30)).toBe(b)
    expect(nearestSession([b, a], 22 * 60)).toBe(b)
    expect(nearestSession([b, a], 16 * 60 + 30)).toBe(a)
    expect(nearestSession([], 600)).toBeNull()
    const u = s(null)
    expect(nearestSession([a, u], 23 * 60)).toBe(u)
  })
})
