import { describe, expect, it } from 'vitest'
import { DEFAULT_RITME } from '../db/defaults'
import { dueReminder, dueScheduleNotice } from './reminders'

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

describe('pengingat jadwal', () => {
  const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
  const lari = { time: '19.30', until: '20.10', title: 'Lari santai 3 km', source: 'latihan', done: false, id: 'plw1' }

  it('30 menit sebelum mulai, satu kali per jendela 15 menit; ke halaman butirnya', () => {
    expect(dueScheduleNotice(m('18:59'), 'stase', [lari])).toBeNull()
    expect(dueScheduleNotice(m('19:00'), 'stase', [lari])).toEqual({
      title: '19.30 Lari santai 3 km',
      body: 'Mulai 30 menit lagi, sampai 20.10.',
      tag: 'levelo-latihan-plw1',
      url: '#/latihan',
    })
    expect(dueScheduleNotice(m('19:14'), 'libur', [lari])).not.toBeNull()
    expect(dueScheduleNotice(m('19:15'), 'stase', [lari])).toBeNull()
  })

  it('hanya latihan, tugas berjam, dan agenda yang belum selesai; diam saat jaga & pasca', () => {
    const items = [
      lari,
      { time: '19.30', title: 'Tentir AB', source: 'tentir' },
      { time: '19.30', title: 'Isya', source: 'ritme' },
      { time: '19.30', title: 'Soal 40', source: 'tugas', done: true, id: 'k1' },
    ]
    expect(dueScheduleNotice(m('19:00'), 'stase', items)?.title).toBe('19.30 Lari santai 3 km')
    expect(dueScheduleNotice(m('19:00'), 'jaga', items)).toBeNull()
    expect(dueScheduleNotice(m('19:00'), 'pasca', items)).toBeNull()
  })

  it('beberapa butir di jendela yang sama digabung; lewat tengah malam tetap dihitung', () => {
    const items = [
      { time: '19.30', title: 'Soal 40', source: 'tugas', id: 'k1' },
      { time: '19.40', title: 'Rapat angkatan', source: 'agenda', id: 'e1' },
    ]
    expect(dueScheduleNotice(m('19:10'), 'stase', items)).toEqual({
      title: '2 jadwal 30 menit lagi',
      body: '19.30 Soal 40\n19.40 Rapat angkatan',
      tag: 'levelo-jadwal-19.30',
      url: '#/kalender',
    })
    const late = [{ time: '00.20', title: 'Kirim laporan', source: 'tugas', id: 'k2' }]
    expect(dueScheduleNotice(m('23:50'), 'libur', late)?.url).toBe('#/tugas')
  })
})
