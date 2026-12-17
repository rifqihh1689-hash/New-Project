import { describe, expect, it, vi } from 'vitest'
import { b64url, encryptPayload, vapidHeader } from './push'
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

/** Dekripsi sisi perangkat (RFC 8291 + RFC 8188); HKDF ditulis ulang dari HMAC (RFC 5869), terpisah dari kode Worker. */
async function decryptAsDevice(body: Uint8Array<ArrayBuffer>, uaPrivate: CryptoKey, uaPublicRaw: Uint8Array, auth: Uint8Array) {
  const join = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
      out.set(p, at)
      at += p.length
    }
    return out
  }
  const text = (s: string) => new TextEncoder().encode(s)
  const hmac = async (key: Uint8Array, data: Uint8Array) =>
    new Uint8Array(
      await crypto.subtle.sign(
        'HMAC',
        await crypto.subtle.importKey('raw', join(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
        join(data),
      ),
    )
  // HKDF satu blok (≤ 32 byte): T(1) = HMAC(PRK, info || 0x01), PRK = HMAC(salt, IKM).
  const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) =>
    (await hmac(await hmac(salt, ikm), join(info, new Uint8Array([1])))).slice(0, len)
  const salt = body.slice(0, 16)
  const rs = new DataView(body.buffer, 16, 4).getUint32(0)
  const idlen = body[20]
  const asPublic = body.slice(21, 21 + idlen)
  const sealed = body.slice(21 + idlen)
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaPrivate, 256))
  const ikm = await hkdf(auth, shared, join(text('WebPush: info\0'), uaPublicRaw, asPublic), 32)
  const cek = await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed))
  return { rs, idlen, delimiter: plain[plain.length - 1], text: new TextDecoder().decode(plain.slice(0, -1)) }
}

async function device() {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return { ua, raw, auth, sub: { p256dh: b64url(raw), auth: b64url(auth) } }
}

describe('push berisi (pengingat jadwal)', () => {
  it('isi dienkripsi aes128gcm dan hanya bisa dibuka perangkat pemilik kunci', async () => {
    const d = await device()
    const text = JSON.stringify({ title: '19.30 Lari santai 3 km', body: 'Mulai 30 menit lagi.' })
    const body = await encryptPayload(d.sub, text)
    expect(new TextDecoder().decode(body)).not.toContain('Lari')
    const out = await decryptAsDevice(body, d.ua.privateKey, d.raw, d.auth)
    expect(out).toEqual({ rs: 4096, idlen: 65, delimiter: 2, text })
    const other = await device()
    await expect(decryptAsDevice(body, other.ua.privateKey, other.raw, other.auth)).rejects.toThrow()
  })

  it('cron: 30 menit sebelum tugas berjam, push berisi ke perangkat berkunci; perangkat lama tanpa kunci dilewati', async () => {
    const k = await keys()
    const d = await device()
    const owner = 'pemilik@contoh.id'
    const tables: Record<string, unknown[]> = {
      pushSubs: [
        { id: 'psh_1', endpoint: 'https://web.push.apple.com/baru', owner, ...d.sub },
        { id: 'psh_2', endpoint: 'https://web.push.apple.com/lama', owner },
      ],
      days: [{ id: `#day:2026-12-07:${owner}`, date: '2026-12-07', type: 'libur', sleepNight: 6, checkedInAt: 1, owner }],
      tasks: [{ id: 'tsk_1', title: 'Soal 40', roleId: '#role:ukmppd', date: '2026-12-07', start: '16.00', end: null, done: false, owner }],
    }
    const pushes: { url: string; headers: Headers; body: Uint8Array<ArrayBuffer> | null }[] = []
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/token')) return Response.json({ accessToken: 'tok', accessTokenExpiration: Date.now() + 3600_000 })
      if (url.startsWith('https://web.push')) {
        pushes.push({ url, headers: new Headers(init?.headers), body: (init?.body as Uint8Array<ArrayBuffer> | undefined) ?? null })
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
    expect(await runReminders(env, at('2026-12-07', '15:20'), fetchFn)).toBe('tidak ada pengingat')
    expect(await runReminders(env, at('2026-12-07', '15:30'), fetchFn)).toBe('jadwal: 201')
    expect(pushes.map((p) => p.url)).toEqual(['https://web.push.apple.com/baru'])
    expect(pushes[0].headers.get('content-encoding')).toBe('aes128gcm')
    expect(pushes[0].headers.get('ttl')).toBe('1800')
    const out = await decryptAsDevice(pushes[0].body!, d.ua.privateKey, d.raw, d.auth)
    expect(JSON.parse(out.text)).toEqual({
      title: '16.00 Soal 40',
      body: 'Mulai 30 menit lagi, sampai 16.30.',
      tag: 'levelo-tugas-tsk_1',
      url: '#/tugas',
    })
  })
})
