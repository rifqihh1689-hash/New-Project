import { describe, expect, it, vi } from 'vitest'
import { b64url, vapidHeader } from './push'
import { runReminders } from './index'

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function keys() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const pub = b64url(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { pair, jwk: JSON.stringify(jwk), pub }
}

const at = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+07:00`)

describe('pengingat push', () => {
  it('header VAPID: JWT ES256 untuk origin layanan push, bisa diverifikasi dengan kunci publik', async () => {
    const k = await keys()
    const h = await vapidHeader('https://web.push.apple.com/abc/def', k.pub, k.jwk, at('2026-12-07', '21:30'))
    const [, jwt, pub] = /^vapid t=([^,]+), k=(.+)$/.exec(h)!
    expect(pub).toBe(k.pub)
    const [head, claims, sig] = jwt.split('.')
    expect(JSON.parse(new TextDecoder().decode(fromB64url(claims)))).toMatchObject({ aud: 'https://web.push.apple.com' })
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      k.pair.publicKey,
      fromB64url(sig),
      new TextEncoder().encode(`${head}.${claims}`),
    )
    expect(ok).toBe(true)
  })

  it('cron: kirim ke semua perangkat hanya saat jatuh tempo; tanpa kunci atau perangkat dilewati', async () => {
    const k = await keys()
    const owner = 'pemilik@contoh.id'
    const tables: Record<string, unknown[]> = {
      pushSubs: [{ id: 'psh_1', endpoint: 'https://fcm.googleapis.com/fcm/send/xyz', owner }],
      days: [{ id: `#day:2026-12-07:${owner}`, date: '2026-12-07', type: 'stase', sleepNight: 5.5, owner }],
      profile: [],
      chapters: [],
    }
    const pushes: { url: string; headers: Headers }[] = []
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/token')) return Response.json({ accessToken: 'tok', accessTokenExpiration: Date.now() + 3600_000 })
      if (url.startsWith('https://fcm')) {
        pushes.push({ url, headers: new Headers(init?.headers) })
        return new Response(null, { status: 201 })
      }
      return Response.json(tables[decodeURIComponent(new URL(url).pathname.replace('/all/', ''))] ?? [])
    }) as unknown as typeof fetch
    const env = {
      DEXIE_DB_URL: 'https://db.contoh.dexie.cloud',
      DEXIE_CLIENT_ID: 'id',
      DEXIE_CLIENT_SECRET: 'rahasia',
      OWNER_EMAIL: owner,
      CONNECTOR_KEY: 'k'.repeat(32),
      VAPID_PUBLIC_KEY: k.pub,
      VAPID_PRIVATE_JWK: k.jwk,
    }
    // Ritme stase bawaan: lihat jam tidur dari ritme; cari jam malam yang jatuh tempo.
    let sent = ''
    for (let m = 18 * 60; m < 24 * 60 && !sent.startsWith('malam'); m += 15) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0')
      const mm = String(m % 60).padStart(2, '0')
      sent = await runReminders(env, at('2026-12-07', `${hh}:${mm}`), fetchFn)
    }
    expect(sent).toBe('malam: 201')
    expect(pushes).toHaveLength(1)
    expect(pushes[0].headers.get('authorization')).toMatch(/^vapid t=/)
    expect(pushes[0].headers.get('topic')).toBe('qawwam-malam')
    expect(await runReminders(env, at('2026-12-07', '13:00'), fetchFn)).toBe('tidak ada pengingat')
    expect(await runReminders({ ...env, VAPID_PRIVATE_JWK: undefined }, at('2026-12-07', '21:30'), fetchFn)).toMatch(/lewati/)
    tables.pushSubs = []
    expect(await runReminders(env, at('2026-12-07', '21:30'), fetchFn)).toMatch(/belum ada perangkat/)
  })
})
