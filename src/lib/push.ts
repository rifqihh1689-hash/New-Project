import { db } from '../db/db'
import { isIOS, isStandalone } from '../features/pwa/install'
import { createId } from './id'

/** Kunci publik VAPID (bukan rahasia). Pasangan privatnya hanya ada di Worker konektor. */
export const VAPID_PUBLIC_KEY = 'BED3eUJNLMZZcGRUwYrLjQ37tJq6NpgfkC8MwmUxEyo8SmVNZl-dCnRrZSZeeCcEGwicAaWLD160uMmP6F4xfAE'

export type PushSupport = 'ok' | 'install' | 'unsupported'

/** iPhone/iPad hanya mendukung notifikasi web bila Levelo dibuka dari Layar Utama. */
export function pushSupport(): PushSupport {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported'
  if (isIOS() && !isStandalone()) return 'install'
  return 'PushManager' in window && 'Notification' in window ? 'ok' : 'unsupported'
}

const keyBytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

const deviceLabel = () => (isIOS() ? 'iPhone/iPad' : /android/i.test(navigator.userAgent) ? 'Android' : 'Komputer')

/** Langganan perangkat ini, bila ada dan masih tercatat di Levelo. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

/** Minta izin, berlangganan, dan simpan endpoint (tersinkron, dibaca Worker). */
export async function enablePush(): Promise<void> {
  if (pushSupport() !== 'ok') throw new Error('Perangkat ini belum bisa menerima notifikasi.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Izin notifikasi ditolak. Izinkan lewat pengaturan perangkat.')
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
  await saveSubscription(sub)
}

const subKeys = (sub: PushSubscription) => {
  const keys = sub.toJSON().keys ?? {}
  return keys.p256dh && keys.auth ? { p256dh: keys.p256dh, auth: keys.auth } : {}
}

async function saveSubscription(sub: PushSubscription): Promise<void> {
  const existing = await db.pushSubs.filter((s) => s.endpoint === sub.endpoint).first()
  const now = Date.now()
  await db.pushSubs.put({
    id: existing?.id ?? createId('psh'),
    endpoint: sub.endpoint,
    device: existing?.device ?? deviceLabel(),
    ...subKeys(sub),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  })
}

/**
 * Langganan lama (sebelum pengingat jadwal) tersimpan tanpa kunci, jadi belum bisa menerima push berisi.
 * Dipanggil saat app dibuka: bila perangkat ini berlangganan dan catatannya belum punya kunci, lengkapi.
 */
export async function refreshPushKeys(): Promise<boolean> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
  const sub = await currentSubscription()
  if (!sub) return false
  const stored = await db.pushSubs.filter((s) => s.endpoint === sub.endpoint).first()
  const keys = subKeys(sub)
  if (!stored || !keys.p256dh || (stored.p256dh === keys.p256dh && stored.auth === keys.auth)) return false
  await saveSubscription(sub)
  return true
}

/** Berhenti berlangganan di perangkat ini. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  const rows = await db.pushSubs.filter((s) => s.endpoint === sub.endpoint).toArray()
  await db.pushSubs.bulkDelete(rows.map((r) => r.id))
  await sub.unsubscribe()
}
