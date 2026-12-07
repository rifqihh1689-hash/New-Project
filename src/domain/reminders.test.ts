import { describe, expect, it } from 'vitest'
import { DEFAULT_RITME } from '../db/defaults'
import { dueReminder } from './reminders'

// Ritme stase: qiyamul lail 03.45, berhenti kerja 22.00.
const ritme = {
  ...DEFAULT_RITME,
  stase: [
    { time: '03.45', title: 'Qiyamul lail' },
    { time: '06.00', title: 'Stase', until: '14.00', work: true },
    { time: '22.00', title: 'Berhenti kerja' },
  ],
}
const at = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+07:00`)
const base = { ritme, chapters: [] }

describe('pengingat', () => {
  it('malam: 21.30–21.44 bila belum check-in; sesudah check-in diam', () => {
    const days = [{ date: '2026-12-07', type: 'stase' as const, sleepNight: 5.5 }]
    expect(dueReminder(at('2026-12-07', '21:29'), { ...base, days })).toBeNull()
    expect(dueReminder(at('2026-12-07', '21:30'), { ...base, days })).toBe('malam')
    expect(dueReminder(at('2026-12-07', '21:44'), { ...base, days })).toBe('malam')
    expect(dueReminder(at('2026-12-07', '21:45'), { ...base, days })).toBeNull()
    expect(dueReminder(at('2026-12-07', '21:30'), { ...base, days: [{ ...days[0], checkedInAt: 1 }] })).toBeNull()
  })

  it('pagi: 04.45 bila jam tidur semalam belum diisi', () => {
    const days = [{ date: '2026-12-07', type: 'stase' as const, sleepNight: null }]
    expect(dueReminder(at('2026-12-07', '04:50'), { ...base, days })).toBe('pagi')
    expect(dueReminder(at('2026-12-07', '04:50'), { ...base, days: [{ ...days[0], sleepNight: 5 }] })).toBeNull()
  })

  it('diam saat jaga dan pasca-jaga (pasca ditebak dari jaga kemarin)', () => {
    expect(dueReminder(at('2026-12-07', '21:30'), { ...base, days: [{ date: '2026-12-07', type: 'jaga', sleepNight: null }] })).toBeNull()
    // Kamis 3 Des jaga hari kerja → Jumat 4 Des pasca-jaga.
    expect(dueReminder(at('2026-12-04', '04:50'), { ...base, days: [{ date: '2026-12-03', type: 'jaga', sleepNight: 5 }] })).toBeNull()
  })
})
