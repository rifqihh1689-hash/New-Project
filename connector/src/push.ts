/**
 * Web Push. Otorisasi memakai VAPID (JWT ES256, RFC 8292).
 * - Tanpa isi: hanya membangunkan service worker app, yang lalu menampilkan teks sesuai jamnya
 *   (check-in malam / jam tidur pagi).
 * - Dengan isi (pengingat jadwal): teks dienkripsi untuk perangkat itu (RFC 8291, aes128gcm), jadi
 *   layanan push (Apple/Google) tidak bisa membacanya. Perlu kunci langganan `p256dh` & `auth`.
 */

export interface PushSub {
  id: string
  endpoint: string
  /** Kunci publik langganan (P-256 mentah, base64url). Langganan lama belum punya. */
  p256dh?: string
  /** Rahasia autentikasi langganan (16 byte, base64url). */
  auth?: string
}

export interface PushEnv {
  /** Kunci publik VAPID, titik P-256 mentah (65 byte) dalam base64url. Sama dengan yang dipakai app. */
  VAPID_PUBLIC_KEY?: string
  /** Kunci privat VAPID dalam bentuk JWK (JSON). Rahasia. */
  VAPID_PRIVATE_JWK?: string
}

const SUBJECT = 'https://rifqihh1689-hash.github.io/New-Project/'

export const b64url = (data: ArrayBuffer | Uint8Array | string): string => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const fromB64url = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const hkdf = async (salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      bytes * 8,
    ),
  )

const label = (s: string) => new TextEncoder().encode(s)

/**
 * Enkripsi isi push untuk satu langganan (RFC 8291 + RFC 8188, satu rekaman aes128gcm).
 * `salt` dan kunci sementara hanya diberikan oleh tes; biasanya dibuat acak tiap pesan.
 */
export async function encryptPayload(
  sub: { p256dh: string; auth: string },
  text: string,
  fixed?: { salt: Uint8Array<ArrayBuffer>; keys: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = fromB64url(sub.p256dh)
  const authSecret = fromB64url(sub.auth)
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)))
  const keys =
    fixed?.keys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, keys.privateKey, 256))
  const ikm = await hkdf(authSecret, shared, concat(label('WebPush: info\0'), uaPublic, asPublic), 32)
  const cek = await hkdf(salt, ikm, label('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, label('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // Satu rekaman: teks + pembatas 0x02 (rekaman terakhir), tanpa bantalan.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(label(text), new Uint8Array([2]))))
  const rs = new Uint8Array([0, 0, 0x10, 0])
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, sealed)
}

/** Header Authorization VAPID untuk satu endpoint (aud = origin layanan push). */
export async function vapidHeader(endpoint: string, publicKey: string, privateJwk: string, nowMs: number): Promise<string> {
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: SUBJECT }))
  const key = await crypto.subtle.importKey('jwk', JSON.parse(privateJwk) as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
  ])
  // WebCrypto mengembalikan tanda tangan r||s (64 byte), bentuk yang diminta JWT ES256.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${header}.${claims}`))
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${publicKey}`
}

/**
 * Kirim satu push; tanpa `payload` isinya kosong. `topic` membuat pengingat yang sama menggantikan yang
 * lama (yang belum terkirim), bukan menumpuk. Push berisi ke langganan tanpa kunci dilewati (0).
 */
export async function sendPush(
  sub: PushSub,
  env: PushEnv,
  topic: string,
  nowMs: number,
  fetchFn: typeof fetch = fetch,
  payload?: string,
): Promise<number> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) throw new Error('Kunci VAPID belum diatur.')
  if (payload != null && !(sub.p256dh && sub.auth)) return 0
  const body = payload != null ? await encryptPayload({ p256dh: sub.p256dh!, auth: sub.auth! }, payload) : null
  const res = await fetchFn(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_JWK, nowMs),
      // Pengingat jadwal tidak berguna setelah butirnya mulai.
      TTL: body ? '1800' : '3600',
      Urgency: 'high',
      Topic: topic,
      ...(body ? { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' } : { 'Content-Length': '0' }),
    },
    ...(body ? { body } : {}),
  })
  return res.status
}
