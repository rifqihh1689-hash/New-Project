import { describe, expect, it } from 'vitest'
import { describeProblem, formatAgo, syncWarning } from './cloud'

const H = 3_600_000
const NOW = 1_800_000_000_000

describe('peringatan sinkron', () => {
  it('belum masuk akun dan sinkron gagal selalu diperingatkan', () => {
    expect(syncWarning('belum-masuk', null, NOW)).toMatch(/Belum masuk akun.*perangkat ini/)
    expect(syncWarning('galat', NOW, NOW)).toMatch(/Sinkron gagal/)
  })

  it('sudah lama tidak tersinkron (> 24 jam) diperingatkan; baru-baru ini tidak', () => {
    expect(syncWarning('offline', NOW - 30 * H, NOW)).toMatch(/Terakhir sinkron 30 j lalu/)
    expect(syncWarning('menyinkron', NOW - 3 * 24 * H, NOW)).toMatch(/3 hari lalu/)
    expect(syncWarning('offline', NOW - 2 * H, NOW)).toBeNull()
    expect(syncWarning('offline', null, NOW)).toBeNull()
  })

  it('tersinkron dan lokal tidak memunculkan peringatan', () => {
    expect(syncWarning('tersinkron', NOW - 100 * H, NOW)).toBeNull()
    expect(syncWarning('lokal', null, NOW)).toBeNull()
  })

  it('format waktu relatif', () => {
    expect(formatAgo(10_000)).toBe('baru saja')
    expect(formatAgo(5 * 60_000)).toBe('5 mnt lalu')
    expect(formatAgo(3 * H)).toBe('3 j lalu')
    expect(formatAgo(72 * H)).toBe('3 hari lalu')
  })

  it('penyebab sinkron gagal dijelaskan, bukan sekadar "gagal"', () => {
    const expired = describeProblem({ type: 'eval', status: 'expired' }, undefined, undefined)
    expect(expired.fatal).toBe(true)
    expect(expired.text).toMatch(/Lisensi akun Dexie Cloud eval sudah berakhir.*pengguna produksi/)
    expect(describeProblem(undefined, 'deactivated', undefined).text).toMatch(/dinonaktifkan/)
    expect(describeProblem({ type: 'prod', status: 'ok' }, 'ok', new Error('Token ditolak')).text).toBe('Token ditolak')
    const soon = describeProblem({ type: 'eval', status: 'ok', evalDaysLeft: 3 }, 'ok', undefined)
    expect(soon).toMatchObject({ fatal: false })
    expect(soon.text).toMatch(/tinggal 3 hari/)
    expect(describeProblem({ type: 'prod', status: 'ok' }, 'ok', undefined)).toEqual({ text: null, fatal: false })
    expect(describeProblem({ type: 'eval', status: 'ok', evalDaysLeft: 20 }, 'ok', undefined).text).toBeNull()
  })

  it('peringatan memuat penyebabnya', () => {
    expect(syncWarning('galat', NOW, NOW, 'Lisensi berakhir.')).toBe('Sinkron gagal. Lisensi berakhir.')
    expect(syncWarning('tersinkron', NOW, NOW, 'Masa evaluasi tinggal 3 hari.')).toBe('Masa evaluasi tinggal 3 hari.')
    expect(syncWarning('tersinkron', NOW, NOW, null)).toBeNull()
  })
})
