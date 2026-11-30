import { describe, expect, it } from 'vitest'
import { formatAgo, syncWarning } from './cloud'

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
})
