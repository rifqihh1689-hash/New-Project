import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { setDayType } from '../../db/daily'
import { db } from '../../db/db'
import { saveSession } from '../../db/tentir'
import { resetDatabase } from '../../test/db-utils'
import { CheckpointCard } from './CheckpointCard'
import { useBeranda } from './data'

const TODAY = '2026-12-16'
const at = (wib: string) => vi.setSystemTime(new Date(`${TODAY}T${wib}:00+07:00`))

function Harness() {
  const data = useBeranda(TODAY)
  return data ? <CheckpointCard data={data} /> : null
}
const mount = () =>
  render(
    <ToastProvider>
      <Harness />
    </ToastProvider>,
  )
const dayOf = async (date = TODAY) => (await db.days.get(`#day:${date}`))!

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at('15:10')
  await resetDatabase()
  await db.chapters.put({
    id: 'ch1',
    name: 'Bedah',
    start: '2026-12-01',
    end: '2026-12-31',
    weight: 'sedang',
    masuk: '06.00',
    pulang: '14.00',
    createdAt: 1,
    updatedAt: 1,
  })
})
afterEach(() => vi.useRealTimers())

describe('Selesai stase', () => {
  it('menyimpan jam pulang nyata, menggeser qailulah & blok belajar, dan mengusulkan jam latihan', async () => {
    await setDayType(TODAY, 'stase')
    await db.plannedWorkouts.put({
      id: `#plw:${TODAY}:beban`,
      date: TODAY,
      kind: 'beban',
      day: 'Atas',
      start: '14.00',
      minutes: 60,
      source: 'manual',
    } as never)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Selesai stase/ }))
    await waitFor(async () => expect((await dayOf()).marks?.pulang).toBe('15.10'))
    expect(await screen.findByText(/Usulan jam sore · pulang 15\.10/)).toBeTruthy()
    // Qailulah 14.30 → 15.40, blok belajar 16.00 → 17.10 (ikut jam pulang, tanpa menunggu persetujuan)
    expect(screen.getByText('15.40')).toBeTruthy()
    expect(screen.getByText('17.10')).toBeTruthy()
    // Jam latihan baru berubah setelah "Terapkan"
    expect((await db.plannedWorkouts.get(`#plw:${TODAY}:beban`))!.start).toBe('14.00')
    fireEvent.click(screen.getByRole('button', { name: /Terapkan/ }))
    await waitFor(async () => expect((await db.plannedWorkouts.get(`#plw:${TODAY}:beban`))!.start).not.toBe('14.00'))
    const moved = (await db.plannedWorkouts.get(`#plw:${TODAY}:beban`))!
    expect(moved.start >= '15.40').toBe(true)
    expect(moved.source).toBe('manual')
    // Urungkan mengembalikan jam semula.
    fireEvent.click(await screen.findByRole('button', { name: 'Urungkan' }))
    await waitFor(async () => expect((await db.plannedWorkouts.get(`#plw:${TODAY}:beban`))!.start).toBe('14.00'))
  })

  it('tombol Selesai stase hanya muncul di hari stase', async () => {
    await setDayType(TODAY, 'libur')
    mount()
    await waitFor(() => expect(screen.queryByRole('button', { name: /Selesai stase/ })).toBeNull())
  })

  it('tidak menyentuh habit, XP, atau tipe hari', async () => {
    await setDayType(TODAY, 'stase')
    const before = { habits: await db.habitLogs.count(), type: (await dayOf()).type }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Selesai stase/ }))
    await waitFor(async () => expect((await dayOf()).marks?.pulang).toBe('15.10'))
    expect(await db.habitLogs.count()).toBe(before.habits)
    expect((await dayOf()).type).toBe(before.type)
  })
})

describe('Selesai tentir', () => {
  it('menyimpan jam dan membuka sesi tentir yang sudah ada, terisi dari jadwal', async () => {
    await setDayType(TODAY, 'stase')
    await saveSession({ student: 'AB', topic: 'Fraktur', date: TODAY, start: '19.00', hours: 2, fee: 170000, paid: false })
    at('20:55')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Selesai tentir/ }))
    await waitFor(async () => expect((await dayOf()).marks?.tentirSelesai).toBe('20.55'))
    expect(await screen.findByDisplayValue('AB')).toBeTruthy()
    expect(screen.getByDisplayValue('Fraktur')).toBeTruthy()
    expect(screen.getByDisplayValue('19.00')).toBeTruthy()
  })
})

describe('Mau tidur & Bangun', () => {
  it('malam: jam tidur disimpan; pagi: Bangun mengisi tidur malam dan total dihitung', async () => {
    await setDayType(TODAY, 'stase')
    at('22:40')
    const first = mount()
    fireEvent.click(await screen.findByRole('button', { name: /Mau tidur/ }))
    await waitFor(async () => expect((await dayOf()).marks?.tidur).toBe('22.40'))
    first.unmount()
    // Pagi berikutnya (hari Levelo 17 Des), setelah 03.00.
    vi.setSystemTime(new Date('2026-12-17T04:05:00+07:00'))
    function Next() {
      const data = useBeranda('2026-12-17')
      return data ? <CheckpointCard data={data} /> : null
    }
    render(
      <ToastProvider>
        <Next />
      </ToastProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /^Bangun/ }))
    await waitFor(async () => expect((await dayOf('2026-12-17')).sleepNight).toBe(5.5))
    expect((await dayOf('2026-12-17')).marks?.bangun).toBe('04.05')
  })

  it('tidur malam yang sudah diisi manual tidak ditimpa', async () => {
    await db.days.put({
      id: `#day:${TODAY}`,
      date: TODAY,
      type: 'stase',
      sleepNight: 6,
      nap: 0,
      workEnd: null,
      note: '',
      marks: { tidur: '22.40' },
      updatedAt: 1,
    } as never)
    vi.setSystemTime(new Date('2026-12-17T04:05:00+07:00'))
    await db.days.put({
      id: '#day:2026-12-17',
      date: '2026-12-17',
      type: 'stase',
      sleepNight: 6.5,
      nap: 0,
      workEnd: null,
      note: '',
      updatedAt: 1,
    } as never)
    function Next() {
      const data = useBeranda('2026-12-17')
      return data ? <CheckpointCard data={data} /> : null
    }
    render(
      <ToastProvider>
        <Next />
      </ToastProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /^Bangun/ }))
    await waitFor(async () => expect((await dayOf('2026-12-17')).marks?.bangun).toBe('04.05'))
    expect((await dayOf('2026-12-17')).sleepNight).toBe(6.5)
    expect(await screen.findByText(/sudah diisi/)).toBeTruthy()
  })
})
