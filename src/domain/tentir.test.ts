import { describe, expect, it } from 'vitest'
import { capacityState, monthRecap, dayTentir, hoursByDay, isLate, parseTentir, sessionRange, summarize, unpaidByStudent } from './tentir'

const s = (start: string | null, hours: number, fee = 85_000 * hours, paid = false, date = '2026-11-05') => ({
  start,
  hours,
  fee,
  paid,
  date,
})

describe('tentir', () => {
  it('jam selesai dan lewat 21.00', () => {
    expect(sessionRange(s('19.00', 1.5))).toBe('19.00–20.30')
    expect(isLate(s('19.30', 1.5))).toBe(false) // pas 21.00
    expect(isLate(s('20.00', 1.5))).toBe(true)
    expect(isLate(s(null, 1))).toBeNull()
  })

  it('ringkasan harian: tepat waktu hanya bila semua sesi ≤ 21.00 dan jam mulai terisi', () => {
    expect(dayTentir([s('16.00', 2), s('19.00', 2)])).toEqual({ hours: 4, count: 2, ok: true, late: false })
    expect(dayTentir([s('16.00', 2), s('20.00', 2)])).toMatchObject({ ok: false, late: true })
    expect(dayTentir([s('16.00', 2), s(null, 1)])).toMatchObject({ ok: null, late: false })
    expect(dayTentir([])).toMatchObject({ ok: false, count: 0 })
  })

  it('Rp per jam, lunas, dan kuota 9–15 jam', () => {
    const sum = summarize([s('19.00', 2, 170_000, true), s('19.00', 1, 120_000), s('20.30', 1, 85_000)])
    expect(sum).toEqual({ hours: 4, count: 3, fee: 375_000, paid: 170_000, perHour: 93_750, late: 1 })
    const cap = { min: 9, max: 15 }
    expect([0, 4, 12, 16].map((h) => capacityState(h, cap))).toEqual(['kosong', 'kurang', 'pas', 'lewat'])
  })

  it('jam per hari Senin–Minggu', () => {
    expect(hoursByDay([s('19.00', 2, 0, false, '2026-11-03'), s('19.00', 1.5, 0, false, '2026-11-03')], '2026-11-02')).toEqual([
      0, 3.5, 0, 0, 0, 0, 0,
    ])
  })

  it('catat cepat: inisial, durasi, jam, tanggal, lunas', () => {
    expect(parseTentir('AB 2j anatomi muskuloskeletal 19.00 besok lunas', '2026-11-05')).toEqual({
      student: 'AB',
      topic: 'Anatomi muskuloskeletal',
      date: '2026-11-06',
      start: '19.00',
      hours: 2,
      paid: true,
    })
    expect(parseTentir('tentir RN 1,5 jam farmako jam 7:30', '2026-11-05')).toMatchObject({
      student: 'RN',
      hours: 1.5,
      start: '07.30',
      topic: 'Farmako',
      paid: false,
    })
    expect(parseTentir('90m blok 12 kardio', '2026-11-05')).toMatchObject({ student: '', hours: 1.5, topic: 'Blok 12 kardio' })
  })

  it('rekap bulanan: hanya sesi bulan itu, kuota diskalakan per hari dalam bulan', () => {
    const r = monthRecap(
      [s('19.00', 2, 170_000, true, '2026-11-03'), s('19.00', 1, 85_000, false, '2026-11-28'), s('19.00', 5, 425_000, true, '2026-10-30')],
      '2026-11',
      { min: 9, max: 15 },
    )
    expect(r).toMatchObject({ hours: 3, fee: 255_000, paid: 170_000, count: 2, state: 'kurang' })
    expect(r.quota).toEqual({ min: 38.6, max: 64.3 }) // 30 hari = 4,2857 minggu
    expect(monthRecap([], '2026-11', { min: 9, max: 15 }).state).toBe('kosong')
  })
})

describe('rekap belum dibayar per murid', () => {
  const x = (student: string, date: string, hours: number, paid = false, packageId: string | null = null) => ({
    student,
    date,
    hours,
    fee: packageId ? 0 : hours * 85_000,
    paid,
    packageId,
  })
  it('jumlahkan jam & Rp per murid, abaikan yang lunas, paket, dan sesi mendatang', () => {
    const rows = unpaidByStudent(
      [
        x('AB', '2026-12-01', 1.5),
        x('AB', '2026-12-03', 1.25),
        x('CD', '2026-12-02', 3),
        x('CD', '2026-12-04', 1, true),
        x('EF', '2026-12-05', 1, true, 'pk'),
        x('GH', '2026-12-20', 2),
      ],
      '2026-12-09',
    )
    expect(rows).toEqual([
      { student: 'CD', count: 1, hours: 3, fee: 255_000, since: '2026-12-02' },
      { student: 'AB', count: 2, hours: 2.8, fee: 233_750, since: '2026-12-01' },
    ])
  })
  it('kosong bila semua sudah dibayar', () => {
    expect(unpaidByStudent([x('AB', '2026-12-01', 1, true)], '2026-12-09')).toEqual([])
  })
})
