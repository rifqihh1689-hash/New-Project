import { useObservable } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { CLOUD_URL, db } from './db'

type UserLicense = { type: 'demo' | 'eval' | 'prod' | 'client'; status: 'ok' | 'expired' | 'deactivated'; evalDaysLeft?: number }

/**
 * Penyebab masalah sinkron yang bisa dijelaskan: lisensi akun Dexie Cloud berakhir/dinonaktifkan (sinkron berhenti),
 * masa evaluasi hampir habis, atau pesan error dari server. `fatal` = sinkron tidak akan jalan sampai diperbaiki.
 */
export function describeProblem(
  user: UserLicense | undefined,
  stateLicense: 'ok' | 'expired' | 'deactivated' | undefined,
  error: Error | undefined,
): { text: string | null; fatal: boolean } {
  const status = stateLicense && stateLicense !== 'ok' ? stateLicense : user && user.status !== 'ok' ? user.status : null
  if (status)
    return {
      text: `Lisensi akun Dexie Cloud ${user?.type ?? 'eval'} ${status === 'expired' ? 'sudah berakhir' : 'dinonaktifkan'}, jadi sinkron berhenti. Data tetap aman di perangkat ini. Jadikan akunmu pengguna produksi di dashboard Dexie Cloud, lalu masuk ulang.`,
      fatal: true,
    }
  if (error?.message) return { text: error.message.slice(0, 160), fatal: false }
  if (user?.type === 'eval' && user.evalDaysLeft != null && user.evalDaysLeft <= 7)
    return {
      text: `Masa evaluasi akun Dexie Cloud tinggal ${user.evalDaysLeft} hari. Setelah itu sinkron berhenti kecuali akun dijadikan pengguna produksi.`,
      fatal: false,
    }
  return { text: null, fatal: false }
}

export type SyncMode = 'lokal' | 'belum-masuk' | 'menyinkron' | 'tersinkron' | 'offline' | 'galat'

export interface SyncInfo {
  mode: SyncMode
  label: string
  email: string | null
  /** Kapan terakhir tersinkron di perangkat ini (ms); `null` bila belum pernah tercatat. */
  lastSyncedAt: number | null
  /** Penjelasan penyebab (lisensi akun, pesan error) atau peringatan masa evaluasi; `null` bila tidak ada. */
  detail: string | null
  /** Jam sekarang (ms), diperbarui tiap menit supaya "x mnt lalu" tidak membeku. */
  now: number
}

const LAST_SYNC_KEY = 'qawwam:terakhir-sinkron'

const readLastSync = (): number | null => {
  try {
    const n = Number(localStorage.getItem(LAST_SYNC_KEY))
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

/** "baru saja", "5 mnt lalu", "3 j lalu", "2 hari lalu". */
export function formatAgo(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000))
  if (m < 1) return 'baru saja'
  if (m < 60) return `${m} mnt lalu`
  if (m < 48 * 60) return `${Math.round(m / 60)} j lalu`
  return `${Math.round(m / 1440)} hari lalu`
}

/**
 * Peringatan yang perlu terlihat jelas (bukan sekadar titik kecil): belum masuk akun berarti data hanya ada di
 * perangkat ini; sinkron gagal; atau sudah lebih dari 24 jam tidak tersinkron. `null` bila tidak ada yang perlu dilaporkan.
 */
export function syncWarning(mode: SyncMode, lastSyncedAt: number | null, now: number, detail: string | null = null): string | null {
  if (mode === 'belum-masuk')
    return 'Belum masuk akun: data hanya ada di perangkat ini dan tidak muncul di perangkat lain. Safari dan ikon di layar utama menyimpan data terpisah.'
  if (mode === 'galat') return `Sinkron gagal. ${detail ?? 'Data tetap aman di perangkat ini; coba lagi dari Setelan.'}`
  if (detail) return detail
  if ((mode === 'offline' || mode === 'menyinkron') && lastSyncedAt && now - lastSyncedAt > 24 * 3_600_000)
    return `Terakhir sinkron ${formatAgo(now - lastSyncedAt)}. Perubahan di perangkat lain mungkin belum masuk.`
  return null
}

const LABELS: Record<SyncMode, string> = {
  lokal: 'Lokal · belum sinkron',
  'belum-masuk': 'Belum masuk',
  menyinkron: 'Menyinkron…',
  tersinkron: 'Tersinkron',
  offline: 'Offline · tersimpan di perangkat',
  galat: 'Sinkron gagal',
}

/** Status sinkron untuk ditampilkan di sidebar / Setelan. */
export function useSyncInfo(): SyncInfo {
  const user = useObservable(db.cloud.currentUser)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const state = useObservable(db.cloud.syncState)
  const synced = !!CLOUD_URL && !!user?.isLoggedIn && state?.phase === 'in-sync'
  useEffect(() => {
    if (synced) localStorage.setItem(LAST_SYNC_KEY, String(Date.now()))
  }, [synced])
  const lastSyncedAt = readLastSync()
  const detail = describeProblem(
    user?.license,
    state?.license,
    state?.phase === 'error' || state?.status === 'error' ? state.error : undefined,
  )
  if (!CLOUD_URL) return { mode: 'lokal', label: LABELS.lokal, email: null, lastSyncedAt, detail: null, now }
  const email = user?.isLoggedIn ? (user.email ?? user.userId ?? null) : null
  let mode: SyncMode
  if (!user?.isLoggedIn) mode = 'belum-masuk'
  else if (!state || state.phase === 'offline' || state.status === 'offline') mode = 'offline'
  else if (detail.fatal || state.phase === 'error' || state.status === 'error') mode = 'galat'
  else if (state.phase === 'in-sync') mode = 'tersinkron'
  else mode = 'menyinkron'
  return { mode, label: LABELS[mode], email, lastSyncedAt, detail: detail.text, now }
}

export async function login(): Promise<void> {
  await db.cloud.login()
}

export async function logout(): Promise<void> {
  await db.cloud.logout()
}

export async function syncNow(): Promise<void> {
  if (CLOUD_URL) await db.cloud.sync({ wait: true, purpose: 'pull' })
}
