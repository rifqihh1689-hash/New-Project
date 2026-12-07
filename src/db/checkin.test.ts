import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { privateId } from '../lib/id'
import { db } from './db'
import { setCheckedIn, setMood } from './daily'

beforeEach(resetDatabase)

const D = '2026-12-07'
const day = () => db.days.get(privateId.day(D))

describe('check-in malam (db)', () => {
  it('menyimpan mood dan catatan; catatan tidak hilang saat mood diganti', async () => {
    await setMood(D, 1, '  capek jaga  ')
    expect(await day()).toMatchObject({ mood: 1, moodNote: 'capek jaga' })
    await setMood(D, 3)
    expect(await day()).toMatchObject({ mood: 3, moodNote: 'capek jaga' })
    await setMood(D, null, '')
    const d = await day()
    expect(d?.mood).toBeUndefined()
    expect(d?.moodNote).toBeUndefined()
  })

  it('menandai selesai dan bisa dibatalkan', async () => {
    await setCheckedIn(D)
    expect((await day())?.checkedInAt).toBeGreaterThan(0)
    await setCheckedIn(D, false)
    expect((await day())?.checkedInAt).toBeUndefined()
  })
})
