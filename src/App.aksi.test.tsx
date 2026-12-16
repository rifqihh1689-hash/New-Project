import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { setDayType } from './db/daily'
import { db } from './db/db'
import { resetDatabase } from './test/db-utils'

const TODAY = '2026-12-16'
const openUrl = (query: string) => window.history.replaceState(null, '', `/New-Project/${query}`)
const dayOf = async () => (await db.days.get(`#day:${TODAY}`))!

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T15:10:00+07:00`) })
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
  window.location.hash = ''
})
afterEach(() => {
  vi.useRealTimers()
  openUrl('')
})

describe('alamat aksi', () => {
  it('?aksi=pulang menjalankan Selesai stase (dengan Urungkan), lalu alamatnya dibersihkan', async () => {
    await setDayType(TODAY, 'stase')
    openUrl('?aksi=pulang')
    render(<App />)
    await waitFor(async () => expect((await dayOf()).marks?.pulang).toBe('15.10'))
    expect(await screen.findByText(/Pulang tercatat/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Urungkan' }).length).toBeGreaterThan(0)
    expect(location.search).toBe('')
  })

  it('?aksi=pulang di hari bukan stase tidak menyimpan apa pun dan memberi tahu', async () => {
    await setDayType(TODAY, 'libur')
    openUrl('?aksi=pulang')
    render(<App />)
    expect(await screen.findByText(/bukan hari stase/)).toBeInTheDocument()
    expect((await dayOf()).marks).toBeUndefined()
  })

  it('?aksi=tidur menyimpan jam tidur; mengulang alamat tidak menimpa', async () => {
    await setDayType(TODAY, 'stase')
    vi.setSystemTime(new Date(`${TODAY}T22:40:00+07:00`))
    openUrl('?aksi=tidur')
    const first = render(<App />)
    await waitFor(async () => expect((await dayOf()).marks?.tidur).toBe('22.40'))
    first.unmount()
    vi.setSystemTime(new Date(`${TODAY}T23:30:00+07:00`))
    openUrl('?aksi=tidur')
    render(<App />)
    expect(await screen.findByText(/sudah tercatat 22\.40/)).toBeInTheDocument()
    expect((await dayOf()).marks?.tidur).toBe('22.40')
  })

  it('?aksi=bangun mengisi tidur malam dari jam tidur kemarin', async () => {
    await db.days.put({
      id: '#day:2026-12-15',
      date: '2026-12-15',
      type: 'stase',
      sleepNight: null,
      nap: 0,
      workEnd: null,
      note: '',
      marks: { tidur: '22.40' },
      updatedAt: 1,
    } as never)
    await setDayType(TODAY, 'stase')
    vi.setSystemTime(new Date(`${TODAY}T04:05:00+07:00`))
    openUrl('#/?aksi=bangun')
    render(<App />)
    await waitFor(async () => expect((await dayOf()).sleepNight).toBe(5.5))
    expect((await dayOf()).marks?.bangun).toBe('04.05')
  })

  it('?aksi=tentir menyimpan jam dan membuka sesi yang sudah ada', async () => {
    const { saveSession } = await import('./db/tentir')
    await setDayType(TODAY, 'stase')
    await saveSession({ student: 'AB', topic: 'Fraktur', date: TODAY, start: '19.00', hours: 2, fee: 170000, paid: false })
    vi.setSystemTime(new Date(`${TODAY}T20:55:00+07:00`))
    openUrl('?aksi=tentir')
    render(<App />)
    await waitFor(async () => expect((await dayOf()).marks?.tentirSelesai).toBe('20.55'))
    expect(await screen.findByDisplayValue('Fraktur')).toBeInTheDocument()
  })

  it('?aksi=uang membuka form catat uang cepat dengan mode Uang', async () => {
    openUrl('?aksi=uang')
    render(<App />)
    const tab = await screen.findByRole('tab', { name: 'Uang', selected: true })
    expect(tab).toBeInTheDocument()
    expect(location.search).toBe('')
  })

  it('aksi tak dikenal diabaikan', async () => {
    openUrl('?aksi=hapus')
    render(<App />)
    await screen.findAllByRole('radiogroup', { name: 'Tipe hari' })
    expect((await db.days.toArray()).some((d) => d.marks)).toBe(false)
    expect(screen.queryByRole('dialog', { name: 'Catat cepat' })).toBeNull()
  })
})
