import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { setCheckedIn, setDayType, setSleep } from '../../db/daily'
import { db } from '../../db/db'
import { resetDatabase } from '../../test/db-utils'
import { CheckInCard, MissedCheckIn } from './CheckIn'
import { useBeranda } from './data'

const TODAY = '2026-12-16'
const YESTERDAY = '2026-12-15'

function Harness() {
  const data = useBeranda(TODAY)
  return data ? (
    <>
      <MissedCheckIn data={data} />
      <CheckInCard data={data} />
    </>
  ) : null
}
const mount = () =>
  render(
    <ToastProvider>
      <Harness />
    </ToastProvider>,
  )
const dayOf = async (date = TODAY) => await db.days.get(`#day:${date}`)
const openCheckIn = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Check-in malam/ }))
  return screen.findByRole('dialog')
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T20:00:00+07:00`))
  localStorage.clear()
  await resetDatabase()
})
afterEach(() => vi.useRealTimers())

describe('Check-in malam', () => {
  it('perkiraan tidur dari ritme tidak disimpan bila tidak diubah atau dipakai', async () => {
    await setDayType(TODAY, 'stase')
    mount()
    const dialog = await openCheckIn()
    expect(await within(dialog).findByText('belum diisi')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Selesai' }))
    expect(await within(dialog).findByText('Hari ini tercatat')).toBeTruthy()
    const day = await dayOf()
    expect(day?.checkedInAt).toBeTruthy()
    expect(day?.sleepNight ?? null).toBeNull()
  })

  it('"Pakai perkiraan" dan +/− menyimpan tidur', async () => {
    await setDayType(TODAY, 'stase')
    mount()
    const dialog = await openCheckIn()
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Pakai perkiraan' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tambah 15 menit' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Selesai' }))
    await waitFor(async () => expect((await dayOf())?.sleepNight).toBeGreaterThan(0))
  })

  it('tidur yang sudah tercatat tidak ditimpa, dan ringkasan menampilkan XP & status lolos', async () => {
    await setDayType(TODAY, 'stase')
    await setSleep(TODAY, 6.5, 0)
    mount()
    const dialog = await openCheckIn()
    expect(await within(dialog).findByText('sudah tercatat')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Selesai' }))
    expect(await within(dialog).findByText('XP')).toBeTruthy()
    expect(within(dialog).getByText('Hari').nextSibling?.textContent).toMatch(/lolos|Tidak ada isi hari/)
    expect((await dayOf())?.sleepNight).toBe(6.5)
  })
})

describe('Kemarin belum dicatat', () => {
  it('muncul bila kemarin dipakai tapi belum check-in, dan check-in-nya menulis ke tanggal kemarin', async () => {
    await setDayType(YESTERDAY, 'stase')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Isi kemarin' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Selesai' }))
    expect(await within(dialog).findByText('Kemarin tercatat')).toBeTruthy()
    expect((await dayOf(YESTERDAY))?.checkedInAt).toBeTruthy()
    expect((await dayOf())?.checkedInAt).toBeFalsy()
  })

  it('tidak muncul setelah kemarin dicatat, setelah dilewati, atau bila kemarin jaga', async () => {
    await setDayType(YESTERDAY, 'jaga')
    const { unmount } = mount()
    await screen.findByRole('button', { name: /Check-in malam/ })
    expect(screen.queryByText('Kemarin belum dicatat')).toBeNull()
    unmount()

    await setDayType(YESTERDAY, 'stase')
    const second = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Lewati' }))
    await waitFor(() => expect(screen.queryByText('Kemarin belum dicatat')).toBeNull())
    second.unmount()

    localStorage.clear()
    await setCheckedIn(YESTERDAY)
    mount()
    await screen.findByRole('button', { name: /Check-in malam/ })
    expect(screen.queryByText('Kemarin belum dicatat')).toBeNull()
  })
})
