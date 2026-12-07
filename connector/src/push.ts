/**
 * Web Push tanpa isi pesan (tanpa enkripsi payload): hanya membangunkan service worker app, yang lalu
 * menampilkan teks pengingat sesuai jamnya. Otorisasi memakai VAPID (JWT ES256, RFC 8292).
 */

export interface PushSub {
  id: string
  endpoint: string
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

/** Kirim satu push kosong. `topic` membuat pengingat yang sama menggantikan yang lama, bukan menumpuk. */
export async function sendPush(sub: PushSub, env: PushEnv, topic: string, nowMs: number, fetchFn: typeof fetch = fetch): Promise<number> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) throw new Error('Kunci VAPID belum diatur.')
  const res = await fetchFn(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_JWK, nowMs),
      TTL: '3600',
      Urgency: 'high',
      Topic: topic,
      'Content-Length': '0',
    },
  })
  return res.status
}
