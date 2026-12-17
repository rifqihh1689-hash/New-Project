/**
 * Connector Levelo untuk Claude (Cloudflare Worker).
 * Endpoint MCP: POST https://<worker>/mcp/<CONNECTOR_KEY>. URL itu sendiri adalah kunci aksesnya,
 * jadi simpan seperti kata sandi; ganti CONNECTOR_KEY untuk mencabut akses.
 */
import { dexieStore, type Env } from './dexie'
import { handleMcp } from './mcp'
import { sendPush, type PushEnv, type PushSub } from './push'
import { DEFAULT_PROFILE, DEFAULT_RITME } from '../../src/db/defaults'
import { dueReminder, dueScheduleNotice } from '../../src/domain/reminders'
import { wibMinutes } from '../../src/domain/time'
import { todaySchedule } from './tools'
import type { Chapter, Day, Profile } from '../../src/types'

/** Perbandingan waktu-konstan supaya kunci tidak bisa ditebak lewat waktu respons. */
export function sameKey(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function configProblem(env: Partial<Env>): string | null {
  const missing = (['DEXIE_DB_URL', 'DEXIE_CLIENT_ID', 'DEXIE_CLIENT_SECRET', 'OWNER_EMAIL', 'CONNECTOR_KEY'] as const).filter(
    (k) => !env[k],
  )
  if (missing.length) return `Belum diatur: ${missing.join(', ')}`
  if ((env.CONNECTOR_KEY ?? '').length < 24) return 'CONNECTOR_KEY minimal 24 karakter.'
  return null
}

/**
 * Dijalankan cron tiap 15 menit: kirim pengingat check-in malam / jam tidur pagi (push kosong) dan
 * pengingat jadwal 30 menit sebelum latihan, tugas berjam, dan agenda (push berisi, hanya ke perangkat
 * yang kuncinya sudah tersimpan).
 */
export async function runReminders(env: Env & PushEnv, now: number, fetchFn: typeof fetch = fetch): Promise<string> {
  if (configProblem(env) || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return 'lewati: konfigurasi belum lengkap'
  const store = dexieStore(env, fetchFn)
  const subs = await store.all<PushSub>('pushSubs')
  if (!subs.length) return 'lewati: belum ada perangkat'
  const [days, profiles, chapters] = await Promise.all([
    store.all<Day>('days'),
    store.all<Profile>('profile'),
    store.all<Chapter>('chapters'),
  ])
  const stored = profiles.find((p) => p.id === DEFAULT_PROFILE.id)
  const reminder = dueReminder(now, { days, ritme: { ...DEFAULT_RITME, ...stored?.ritme }, chapters })
  const keyed = subs.filter((s) => s.p256dh && s.auth)
  const day = keyed.length ? await todaySchedule(store, now) : null
  const notice = day ? dueScheduleNotice(wibMinutes(now), day.dayType, day.items) : null
  if (!reminder && !notice) return 'tidak ada pengingat'
  const statuses = (results: PromiseSettledResult<number>[]) =>
    results.map((r) => (r.status === 'fulfilled' ? r.value : 'galat')).join(', ')
  const out: string[] = []
  if (reminder)
    out.push(`${reminder}: ${statuses(await Promise.allSettled(subs.map((s) => sendPush(s, env, `qawwam-${reminder}`, now, fetchFn))))}`)
  if (notice)
    out.push(
      `jadwal: ${statuses(await Promise.allSettled(keyed.map((s) => sendPush(s, env, 'levelo-jadwal', now, fetchFn, JSON.stringify(notice)))))}`,
    )
  return out.join('; ')
}

export default {
  async scheduled(_event: unknown, env: Env & PushEnv, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(runReminders(env, Date.now()).then((r) => console.log(`pengingat: ${r}`)))
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/' || url.pathname === '') return new Response('Levelo connector. Endpoint MCP ada di /mcp/<kunci>.\n')
    const match = /^\/mcp\/([^/]+)\/?$/.exec(url.pathname)
    const problem = configProblem(env)
    if (!match || problem || !sameKey(decodeURIComponent(match[1]), env.CONNECTOR_KEY)) {
      // Konfigurasi kurang hanya diungkap ke pemilik kunci yang benar; selain itu 404 polos.
      if (match && problem && env.CONNECTOR_KEY && sameKey(decodeURIComponent(match[1]), env.CONNECTOR_KEY))
        return new Response(problem, { status: 500 })
      return new Response('Not found', { status: 404 })
    }
    return handleMcp(request, { store: dexieStore(env), now: Date.now() })
  },
}
