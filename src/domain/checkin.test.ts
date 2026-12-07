import { describe, expect, it } from 'vitest'
import { lowMoodRun, ritmeNightSleep } from './checkin'

describe('check-in malam', () => {
  it('menghitung malam berat berturut-turut; hari ini kosong dihitung dari kemarin', () => {
    const days = [
      { date: '2026-12-04', mood: 1 as const },
      { date: '2026-12-05', mood: 1 as const },
      { date: '2026-12-06', mood: 1 as const },
    ]
    expect(lowMoodRun(days, '2026-12-07')).toBe(3)
    expect(lowMoodRun([...days, { date: '2026-12-07', mood: 2 as const }], '2026-12-07')).toBe(0)
    expect(
      lowMoodRun(
        [
          { date: '2026-12-05', mood: 1 as const },
          { date: '2026-12-07', mood: 1 as const },
        ],
        '2026-12-07',
      ),
    ).toBe(1)
  })

  it('perkiraan tidur dari ritme: 22.00 sampai qiyamul lail 03.45 = 5,75 jam', () => {
    const stase = [
      { time: '03.45', title: 'Qiyamul lail' },
      { time: '14.30', title: 'Qailulah' },
      { time: '22.00', title: 'Berhenti kerja' },
    ]
    expect(ritmeNightSleep(stase)).toBe(5.75)
    expect(
      ritmeNightSleep([
        { time: '03.45', title: 'Qiyamul lail' },
        { time: '21.00', title: 'Tidur' },
      ]),
    ).toBe(6.75)
    expect(ritmeNightSleep([{ time: '14.30', title: 'Tidur sore' }])).toBeNull()
  })
})
