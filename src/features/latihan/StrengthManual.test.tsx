import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { db } from '../../db/db'
import { saveSplit } from '../../db/training'
import { resetDatabase } from '../../test/db-utils'
import type { StrengthEntry, Workout } from '../../types'
import { loadLatihan } from './data'
import { StrengthForm } from './forms'

beforeEach(resetDatabase)

const TODAY = '2026-12-16'
const wk = (date: string, day: string, entries: StrengthEntry[]): Workout => ({
  id: `wk_${date}`,
  date,
  kind: 'beban',
  day,
  entries,
  run: null,
  note: '',
  createdAt: 1,
  updatedAt: 1,
})
const sets = (n: number, kg: number, reps: number) => Array.from({ length: n }, () => ({ kg, reps }))

async function mount(pickedDay = 'Atas') {
  await saveSplit('atas-bawah')
  // 7 Des (dengan pemanasan tak bertanda, seperti data asli) dan 10 Des: semua Atas, rasa "pas".
  await db.workouts.bulkPut([
    wk('2026-12-07', 'Atas', [
      { exerciseId: '#ex:bench', sets: sets(3, 60, 6), feel: 'pas' },
      { exerciseId: '#ex:pulldown', sets: [{ kg: 40, reps: 6 }, ...sets(3, 65, 6)], feel: 'pas' },
    ]),
    wk('2026-12-10', 'Atas', [
      { exerciseId: '#ex:bench', sets: sets(3, 60, 8), feel: 'pas' },
      { exerciseId: '#ex:pulldown', sets: sets(3, 65, 8), feel: 'pas' },
    ]),
  ])
  const data = await loadLatihan(TODAY, pickedDay)
  render(
    <ToastProvider>
      <StrengthForm open onClose={() => {}} today={TODAY} data={data} />
    </ToastProvider>,
  )
  return data
}

describe('rekap manual terisi dari rencana', () => {
  it('gerakan yang pernah dilatih di hari yang sama langsung terisi dari resep ("sesuai rencana")', async () => {
    await mount()
    // Bench 3×8 @60 semua batas atas → naik ke 62,5 mulai dari 5 rep.
    const bench = screen.getByLabelText('Pakai Bench press') as HTMLInputElement
    expect(bench.checked).toBe(true)
    const card = bench.closest('div.rounded-xl') as HTMLElement
    expect(within(card).getByText(/3×5 · 62[.,]5 kg/)).toBeTruthy()
    expect(within(card).getByText('sesuai rencana')).toBeTruthy()
    // Gerakan yang belum pernah dicatat tidak ikut tercentang.
    expect((screen.getByLabelText('Pakai Overhead press') as HTMLInputElement).checked).toBe(false)
  })

  it('Simpan langsung menyimpan semua gerakan terisi: tanpa mengetik angka', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi \(2 gerakan\)/ }))
    await waitFor(async () => expect(await db.workouts.count()).toBe(3))
    const w = (await db.workouts.toArray()).find((x) => x.date === TODAY)!
    expect(w).toMatchObject({ kind: 'beban', day: 'Atas' })
    const bench = w.entries.find((e) => e.exerciseId === '#ex:bench')!
    expect(bench.sets).toEqual(sets(3, 62.5, 5))
    // Tidak ada rasa "pas" palsu: tidak diisi = tidak disimpan.
    expect(bench.feel).toBeUndefined()
  })

  it('"Sama seperti terakhir" mengisi ulang dari sesi terakhir', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /Sama seperti terakhir/ }))
    const card = (screen.getByLabelText('Pakai Bench press') as HTMLInputElement).closest('div.rounded-xl') as HTMLElement
    expect(within(card).getByText(/3×8 · 60 kg/)).toBeTruthy()
    expect(within(card).getByText('diubah dari rencana')).toBeTruthy()
  })
})
