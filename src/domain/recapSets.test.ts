import { describe, expect, it } from 'vitest'
import {
  buildRecap,
  carryKg,
  feelFromRir,
  lastSets,
  nextSet,
  plannedSets,
  sameSets,
  setsToSave,
  stepKg,
  type PreviewRow,
  type SetRow,
} from './recap'
import { NEW_EXERCISE } from './recap'
import { exerciseHistory, prescribe } from './training'
import type { Exercise, Workout } from '../types'

const ex: Exercise = {
  id: 'e1',
  name: 'Bench press',
  group: 'upper',
  muscle: 'dada',
  repMin: 5,
  repMax: 8,
  sets: 3,
  increment: 2.5,
  archived: false,
  order: 1,
  createdAt: 0,
  updatedAt: 0,
}
const w = (date: string, sets: { kg: number; reps: number; warmup?: boolean }[]): Workout => ({
  id: date,
  date,
  kind: 'beban',
  day: 'Atas',
  entries: [{ exerciseId: 'e1', sets }],
  run: null,
  note: '',
  createdAt: 0,
  updatedAt: 0,
})
const row = (kg: number, reps: number, done = true, warmup = false): SetRow => ({ kg, reps, done, warmup })

describe('set dari resep', () => {
  it('beban naik → mulai dari rep bawah, jumlah set dari resep', () => {
    const h = exerciseHistory('e1', [
      w('2026-12-10', [
        { kg: 60, reps: 8 },
        { kg: 60, reps: 8 },
        { kg: 60, reps: 8 },
      ]),
    ])
    const plan = prescribe(ex, h)
    expect(plan).toMatchObject({ action: 'naik', kg: 62.5 })
    expect(plannedSets(plan, h[0])).toEqual([row(62.5, 5), row(62.5, 5), row(62.5, 5)])
  })

  it('tambah-rep: rep sesi lalu + 1 per set (maks. rep atas)', () => {
    const h = exerciseHistory('e1', [
      w('2026-12-10', [
        { kg: 60, reps: 6 },
        { kg: 60, reps: 6 },
        { kg: 60, reps: 8 },
      ]),
    ])
    const plan = prescribe(ex, h)
    expect(plan.action).toBe('tambah-rep')
    expect(plannedSets(plan, h[0]).map((s) => s.reps)).toEqual([7, 7, 8])
  })

  it('gerakan belum pernah dicatat (tanpa beban resep) → kosong', () => {
    expect(plannedSets(prescribe(ex, []), undefined)).toEqual([])
  })

  it('"sama seperti terakhir" menyalin semua set, termasuk pemanasan', () => {
    const h = exerciseHistory('e1', [
      w('2026-12-07', [
        { kg: 40, reps: 6, warmup: true },
        { kg: 65, reps: 6 },
      ]),
    ])
    expect(lastSets(h[0])).toEqual([row(40, 6, true, true), row(65, 6)])
    expect(lastSets(undefined)).toEqual([])
  })

  it('sameSets membedakan perubahan kecil', () => {
    expect(sameSets([row(60, 8)], [row(60, 8)])).toBe(true)
    expect(sameSets([row(60, 8)], [row(60, 7)])).toBe(false)
    expect(sameSets([row(60, 8)], [row(60, 8, false)])).toBe(false)
  })
})

describe('input cepat per set', () => {
  it('hanya set tercentang dengan rep > 0 yang disimpan', () => {
    expect(setsToSave([row(60, 8), row(60, 8, false), row(60, 0), row(0, 8, true, true)])).toEqual([
      { kg: 60, reps: 8 },
      { kg: 0, reps: 8, warmup: true },
    ])
  })

  it('beban terbawa ke set berikutnya yang belum dicentang dan masih sama', () => {
    const rows = [row(60, 8, false), row(60, 8, false), row(65, 8, false)]
    expect(carryKg(rows, 0, 62.5).map((s) => s.kg)).toEqual([62.5, 62.5, 65])
    expect(carryKg(rows, 0, 62.5)[0].done).toBe(true)
    // set yang sudah dicentang tidak ikut berubah
    expect(carryKg([row(60, 8, false), row(60, 8, true)], 0, 70).map((s) => s.kg)).toEqual([70, 60])
  })

  it('set baru meneruskan beban & rep set sebelumnya; stepper ±2,5 kg tidak negatif', () => {
    expect(nextSet(row(54, 8))).toEqual({ kg: 54, reps: 8, done: false, warmup: false })
    expect(stepKg(60, 1)).toBe(62.5)
    expect(stepKg(1, -1)).toBe(0)
  })

  it('RIR → rasa: 0–1 berat, 2 pas, 3 ringan', () => {
    expect([0, 1, 2, 3].map((r) => feelFromRir(r as 0 | 1 | 2 | 3))).toEqual(['berat', 'berat', 'pas', 'ringan'])
  })
})

describe('pemanasan tidak ikut mesin progresi; data lama tetap terbaca', () => {
  it('set pemanasan tidak masuk e1RM maupun beban kerja', () => {
    const flagged = exerciseHistory('e1', [
      w('2026-12-07', [
        { kg: 60, reps: 15, warmup: true },
        { kg: 65, reps: 6 },
      ]),
    ])
    const unflagged = exerciseHistory('e1', [
      w('2026-12-07', [
        { kg: 60, reps: 15 },
        { kg: 65, reps: 6 },
      ]),
    ])
    expect(flagged[0].e1rm).toBeLessThan(unflagged[0].e1rm)
    expect(flagged[0].workKg).toBe(65)
  })

  it('entri yang hanya berisi pemanasan diabaikan; set pemanasan tidak dihitung sebagai set kerja', () => {
    const h = exerciseHistory('e1', [
      w('2026-12-07', [{ kg: 20, reps: 10, warmup: true }]),
      w('2026-12-10', [{ kg: 40, reps: 8, warmup: true }, ...Array.from({ length: 3 }, () => ({ kg: 60, reps: 8 }))]),
    ])
    expect(h.map((x) => x.date)).toEqual(['2026-12-10'])
    // 3 set kerja @60 semuanya 8 rep → naik; pemanasan 40 kg tidak mengganggu.
    expect(prescribe(ex, h)).toMatchObject({ action: 'naik', kg: 62.5 })
  })

  it('data 7 & 10 Des (tanpa field baru, pemanasan 40 kg tak bertanda) memberi resep yang sama seperti sebelumnya', () => {
    const pulldown = { ...ex, id: 'pd', repMin: 6, repMax: 10 }
    const wo = (date: string, sets: { kg: number; reps: number }[]): Workout => ({
      ...w(date, sets),
      entries: [{ exerciseId: 'pd', sets, feel: 'pas' }],
    })
    const h = exerciseHistory('pd', [
      wo('2026-12-07', [
        { kg: 40, reps: 6 },
        { kg: 65, reps: 6 },
        { kg: 65, reps: 6 },
        { kg: 65, reps: 6 },
      ]),
      wo('2026-12-10', [
        { kg: 65, reps: 8 },
        { kg: 65, reps: 8 },
        { kg: 65, reps: 8 },
      ]),
    ])
    expect(h.map((x) => x.workKg)).toEqual([65, 65])
    expect(prescribe(pulldown, h)).toMatchObject({ action: 'tambah-rep', kg: 65 })
  })
})

describe('gerakan baru dari tempel catatan', () => {
  const row = {
    skip: false,
    choice: NEW_EXERCISE,
    newName: 'Hammer curl',
    newMuscle: 'bisep',
    sets: '3',
    kg: '12',
    reps: '10',
  } as unknown as PreviewRow

  it('masuk hari sesi ini bila program sudah diatur, selain itu ikut otot', () => {
    expect(buildRecap([row], [ex], 1, { split: 'atas-bawah', day: 'Atas' }).created[0].program).toEqual({ 'atas-bawah': ['Atas'] })
    expect(buildRecap([row], [ex], 1).created[0].program).toBeUndefined()
  })
})
