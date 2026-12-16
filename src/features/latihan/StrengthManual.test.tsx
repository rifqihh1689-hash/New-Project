import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { db } from '../../db/db'
import { loadWeekPlan } from '../../db/schedule'
import { updateRules } from '../../db/structure'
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

  it('input cepat: stepper ±2,5 kg, beban terbawa ke set berikutnya, set tak dicentang tidak disimpan', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /Sama seperti terakhir/ }))
    // buka Bench
    fireEvent.click(screen.getByText('Bench press'))
    const kg = (k: number) => screen.getByLabelText(`Bench press set ${k} beban kg`) as HTMLInputElement
    fireEvent.click(screen.getAllByLabelText('Tambah Bench press set 1 beban kg')[0])
    expect(kg(1).value).toBe('62.5')
    // set 2 & 3 sudah tercentang (dari "terakhir"), jadi tidak ikut terbawa
    expect(kg(2).value).toBe('60')
    // set tak dicentang tidak disimpan
    fireEvent.click(screen.getByLabelText('Bench press set 3 selesai'))
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi/ }))
    await waitFor(async () => expect(await db.workouts.count()).toBe(3))
    const bench = (await db.workouts.toArray()).find((x) => x.date === TODAY)!.entries.find((e) => e.exerciseId === '#ex:bench')!
    expect(bench.sets).toEqual([
      { kg: 62.5, reps: 8 },
      { kg: 60, reps: 8 },
    ])
  })

  it('pemanasan, RIR dan per sisi tersimpan; rasa diturunkan dari RIR', async () => {
    await mount()
    fireEvent.click(screen.getByText('Bench press'))
    fireEvent.click(screen.getByLabelText('Bench press set 1 pemanasan'))
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /Sisa rep set terakhir Bench press/ })).getByRole('radio', { name: '2' }))
    fireEvent.click(screen.getAllByLabelText('per sisi')[0])
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi/ }))
    await waitFor(async () => expect(await db.workouts.count()).toBe(3))
    const bench = (await db.workouts.toArray()).find((x) => x.date === TODAY)!.entries.find((e) => e.exerciseId === '#ex:bench')!
    expect(bench).toMatchObject({ rir: 2, feel: 'pas', perSide: true })
    expect(bench.sets[0]).toMatchObject({ warmup: true })
    expect(bench.sets[1].warmup).toBeUndefined()
  })

  it('menyimpan rekap menandai sesi beban terjadwal hari itu selesai (tanpa mengubah jadwal)', async () => {
    await db.plannedWorkouts.put({
      id: `#plw:${TODAY}:beban`,
      date: TODAY,
      kind: 'beban',
      day: 'Atas',
      start: '16:00',
      minutes: 60,
      source: 'manual',
    } as never)
    await mount()
    const before = await loadWeekPlan(TODAY, null)
    expect(before.days.flatMap((d) => d.sessions).find((x) => x.p.date === TODAY)?.state).not.toBe('selesai')
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi/ }))
    expect(await screen.findByText(/sesi terjadwal 16:00 ditandai selesai/)).toBeTruthy()
    const after = await loadWeekPlan(TODAY, null)
    const s = after.days.flatMap((d) => d.sessions).find((x) => x.p.date === TODAY)!
    expect(s.state).toBe('selesai')
    expect(after.doneStrength).toBeGreaterThanOrEqual(1)
    // Jadwalnya sendiri utuh.
    expect(await db.plannedWorkouts.count()).toBe(1)
  })

  it('isi mundur mengikuti aturan: hari ini + backfillDays hari ke belakang; hari program dari jadwal tanggal itu', async () => {
    await db.plannedWorkouts.put({
      id: '#plw:2026-12-15:beban',
      date: '2026-12-15',
      kind: 'beban',
      day: 'Bawah',
      start: '16:00',
      minutes: 60,
      source: 'manual',
    } as never)
    await updateRules({ backfillDays: 3 })
    await mount()
    const chips = within(screen.getByRole('radiogroup', { name: 'Tanggal sesi' })).getAllByRole('radio')
    // hari ini, kemarin, 2 dan 3 hari lalu + "Tanggal lain"
    expect(chips).toHaveLength(5)
    expect(chips[0].textContent).toMatch(/Hari ini/)
    expect(chips[1].textContent).toMatch(/Kemarin · Bawah/)
    fireEvent.click(chips[1])
    // Hari Bawah: gerakan Atas tidak tampil.
    expect(screen.queryByLabelText('Pakai Bench press')).toBeNull()
    fireEvent.click(screen.getByLabelText('Pakai Squat'))
    fireEvent.click(screen.getByText('Squat'))
    fireEvent.click(screen.getByLabelText('Squat set 1 selesai'))
    fireEvent.change(screen.getByLabelText('Squat set 1 beban kg'), { target: { value: '80' } })
    fireEvent.change(screen.getByLabelText('Squat set 1 repetisi'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi/ }))
    await waitFor(async () => expect((await db.workouts.toArray()).some((x) => x.date === '2026-12-15')).toBe(true))
    const w = (await db.workouts.toArray()).find((x) => x.date === '2026-12-15')!
    expect(w).toMatchObject({ day: 'Bawah', kind: 'beban' })
  })
})
