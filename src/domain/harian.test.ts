import { describe, expect, it } from 'vitest'
import { parseDuration, parseImport, parseMood, parseSleepHours } from './importer'

const ctx = { roles: [], today: '2026-12-07' }

describe('catatan harian (parsing)', () => {
  it('tidur: rentang jam melewati tengah malam, angka, menit', () => {
    expect(parseSleepHours('23.30–05.00')).toBe(5.5)
    expect(parseSleepHours('22:00 - 03.45')).toBe(5.75)
    expect(parseSleepHours('5,5 jam')).toBe(5.5)
    expect(parseSleepHours('330 menit')).toBe(5.5)
    expect(parseSleepHours('banyak')).toBeNull()
    expect(parseDuration('45 mnt')).toBe(0.75)
    expect(parseDuration('1')).toBe(1)
  })

  it('suasana hati', () => {
    expect([parseMood('berat'), parseMood('Biasa aja'), parseMood('baik'), parseMood('😞'), parseMood('???')]).toEqual([1, 2, 3, 1, null])
  })

  it('item lengkap; tanggal bawaan hari ini; batas 7 hari; kosong ditolak', () => {
    const [row] = parseImport(JSON.stringify([{ jenis: 'harian', tidur: '5,75', habit: 'Blok belajar, Qailulah', mood: 'biasa' }]), ctx)
    expect(row.item).toEqual({ kind: 'harian', date: '2026-12-07', sleepNight: 5.75, habits: ['Blok belajar', 'Qailulah'], mood: 2 })
    expect(parseImport(JSON.stringify([{ jenis: 'harian', tanggal: '2026-11-20', mood: 'baik' }]), ctx)[0].error).toMatch(/7 hari/)
    expect(parseImport(JSON.stringify([{ jenis: 'harian' }]), ctx)[0].error).toMatch(/kosong/)
  })
})
