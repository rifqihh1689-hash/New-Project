import { describe, expect, it, vi } from 'vitest'
import { dexieStore, type Env } from './dexie'
import worker, { sameKey } from './index'
import { handleMcp } from './mcp'

const OWNER = 'pemilik@contoh.id'
const KEY = 'k'.repeat(32)
const env: Env = {
  DEXIE_DB_URL: 'https://db.contoh.dexie.cloud',
  DEXIE_CLIENT_ID: 'id',
  DEXIE_CLIENT_SECRET: 'rahasia',
  OWNER_EMAIL: OWNER,
  CONNECTOR_KEY: KEY,
}
// Kamis 5 Nov 2026, 10.00 WIB.
const NOW = Date.UTC(2026, 10, 5, 3, 0)

/** Dexie Cloud palsu: bentuk data seperti di server (ID privat bersufiks userId, owner/realmId, $$ts). */
function fakeCloud(tables: Record<string, Record<string, unknown>[]>) {
  const cloud = (row: Record<string, unknown>, owner = OWNER) => ({
    ...row,
    id: String(row.id).startsWith('#') ? `${row.id}:${owner}` : row.id,
    owner,
    realmId: owner,
    $$ts: 1,
  })
  const data: Record<string, Record<string, unknown>[]> = {}
  for (const [t, rows] of Object.entries(tables)) data[t] = rows.map((r) => cloud(r))
  const posted: { table: string; rows: Record<string, unknown>[] }[] = []
  let tokens = 0
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname === '/token') {
      tokens++
      const body = JSON.parse(String(init?.body))
      if (body.client_secret !== 'rahasia') return new Response('no', { status: 401 })
      return Response.json({ type: 'tokens', accessToken: 'tok', accessTokenExpiration: NOW + 3600_000 + Date.now() })
    }
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer tok')
    const table = decodeURIComponent(url.pathname.replace('/all/', ''))
    if (init?.method === 'POST') {
      const rows = JSON.parse(String(init.body))
      posted.push({ table, rows })
      return new Response(null, { status: 200 })
    }
    if (!data[table]) return new Response(`Primary key for table '${table}' not known. Please let a client sync`, { status: 422 })
    return Response.json(data[table])
  })
  return { fetchFn, posted, data, cloud, tokenCount: () => tokens }
}

let nextId = 1
const rpc = (method: string, params?: Record<string, unknown>) =>
  new Request('https://w.example/mcp/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  })

async function call(c: ReturnType<typeof fakeCloud>, name: string, args: Record<string, unknown> = {}) {
  const res = await handleMcp(rpc('tools/call', { name, arguments: args }), { store: dexieStore(env, c.fetchFn), now: NOW })
  const body = (await res.json()) as { result: { content: { text: string }[]; isError?: boolean; structuredContent?: unknown } }
  return body.result
}

const task = (id: string, date: string, done: boolean, roleId = '#role:ukmppd') => ({
  id,
  title: `Tugas ${id}`,
  roleId,
  date,
  due: null,
  important: false,
  size: 'besar',
  subtasks: [],
  done,
  doneAt: null,
  source: 'manual',
  createdAt: 1,
  updatedAt: 1,
})

const sample = () =>
  fakeCloud({
    profile: [{ id: '#profile', name: '', ritme: {}, rules: {}, tentirCapacity: { min: 9, max: 15 }, updatedAt: 1 }],
    days: [
      { id: '#day:2026-11-04', date: '2026-11-04', type: 'stase', sleepNight: 6, nap: 0.5, workEnd: 'ok', note: '', updatedAt: 1 },
      { id: '#day:2026-11-05', date: '2026-11-05', type: 'stase', sleepNight: 5, nap: 0, workEnd: null, note: '', updatedAt: 1 },
    ],
    tasks: [task('tsk_a', '2026-11-04', true), task('tsk_b', '2026-11-04', false, '#role:orto'), task('tsk_c', '2026-11-05', true)],
    lifeRoles: [
      {
        id: '#role:orto',
        name: 'Ortopedi & PPDS',
        color: '#e8925b',
        order: 3,
        recovery: false,
        archived: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    transactions: [
      { id: 'trx_1', amount: 25_000, type: 'expense', categoryId: 'cat_kopi', date: '2026-11-04', note: '', createdAt: 1, updatedAt: 1 },
      {
        id: 'trx_2',
        amount: 500_000,
        type: 'income',
        categoryId: '#cat:kiriman',
        date: '2026-11-05',
        note: '',
        createdAt: 1,
        updatedAt: 1,
      },
      { id: 'trx_3', amount: 99_000, type: 'expense', categoryId: '#cat:makan', date: '2026-10-01', note: '', createdAt: 1, updatedAt: 1 },
    ],
    categories: [
      { id: 'cat_kopi', name: 'Kopi', icon: 'tag', color: '#7c4a2d', kind: 'expense', builtIn: false, createdAt: 1, updatedAt: 1 },
    ],
    workouts: [
      {
        id: 'wko_1',
        date: '2026-11-02',
        kind: 'beban',
        entries: [{ exerciseId: '#ex:bench', sets: [8, 8, 8].map((reps) => ({ kg: 60, reps })), feel: 'pas' }],
        run: null,
        note: '',
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  })

describe('akses', () => {
  it('URL tanpa kunci yang benar → 404; kunci dibandingkan waktu-konstan', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const get = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://w.example${path}`, init), env)
    expect((await get('/')).status).toBe(200)
    expect((await get('/mcp/salah', { method: 'POST', body: '{}' })).status).toBe(404)
    expect((await get(`/mcp/${KEY}`)).status).toBe(405) // GET tidak dipakai
    expect(
      (await worker.fetch(new Request(`https://w.example/mcp/${KEY}`, { method: 'POST' }), { ...env, CONNECTOR_KEY: 'pendek' })).status,
    ).toBe(404)
    expect(sameKey('abc', 'abc')).toBe(true)
    expect(sameKey('abc', 'abd')).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('protokol MCP', () => {
  it('initialize, notifikasi 202, tools/list, method tak dikenal', async () => {
    const c = sample()
    const ctx = { store: dexieStore(env, c.fetchFn), now: NOW }
    const init = await (await handleMcp(rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {} }), ctx)).json()
    expect(init.result).toMatchObject({ protocolVersion: '2025-03-26', serverInfo: { name: 'qawwam' }, capabilities: { tools: {} } })
    expect(init.result.instructions).toMatch(/identitas pasien/)
    const note = new Request('https://w/mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    })
    expect((await handleMcp(note, ctx)).status).toBe(202)
    const list = await (await handleMcp(rpc('tools/list'), ctx)).json()
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
      'get_overview',
      'get_summary',
      'list_records',
      'get_training_plan',
      'get_schedule',
      'propose',
    ])
    expect(list.result.tools.find((t: { name: string }) => t.name === 'propose').annotations.readOnlyHint).toBe(false)
    expect((await (await handleMcp(rpc('apa/ini'), ctx)).json()).error.code).toBe(-32601)
    const bad = new Request('https://w/mcp', { method: 'POST', body: '{' })
    expect((await handleMcp(bad, ctx)).status).toBe(400)
  })
})

describe('alat baca', () => {
  it('get_overview: hari ini, peran bawaan + yang diubah, level dari XP', async () => {
    const c = sample()
    const r = await call(c, 'get_overview')
    expect(r.isError).toBeUndefined()
    const o = r.structuredContent as Record<string, any>
    expect(o.today).toBe('2026-11-05')
    expect(o.dayType).toBe('stase')
    expect(o.roles.find((x: { id: string }) => x.id === '#role:orto').name).toBe('Ortopedi & PPDS')
    expect(o.roles.length).toBeGreaterThanOrEqual(6)
    expect(o.level.totalXp).toBeGreaterThan(0)
    expect(o.pendingProposals).toBe(0)
    expect(c.tokenCount()).toBe(1) // token dipakai ulang dalam satu permintaan
  })

  it('get_summary: XP & tugas per peran; ID privat dari server dinormalkan', async () => {
    const c = sample()
    const s = (await call(c, 'get_summary', { from: '2026-11-04', to: '2026-11-05' })).structuredContent as Record<string, any>
    expect(s.days.map((d: { date: string }) => d.date)).toEqual(['2026-11-04', '2026-11-05'])
    expect(s.days[0]).toMatchObject({ type: 'stase', sleepTotal: 6.5, tasks: '1/2' })
    expect(s.days[0].xp).toBe(48) // (tugas besar 20 + habit tidur ≥ 6 j 10 + berhenti kerja ≤ 21.00 10) × 1,2
    expect(s.totals.tasksByRole['Ortopedi & PPDS']).toEqual({ done: 0, total: 1 })
    expect(s.totals.money).toEqual({ income: 500_000, expense: 25_000, balance: 475_000, expenseByCategory: { Kopi: 25_000 } })
    expect((await call(c, 'get_summary', { from: '2026-11-05', to: '2026-11-01' })).isError).toBe(true)
  })

  it('list_records menyaring tanggal dan membuang kolom Dexie Cloud', async () => {
    const c = sample()
    const r = (await call(c, 'list_records', { table: 'tasks', from: '2026-11-05' })).structuredContent as Record<string, any>
    expect(r.count).toBe(1)
    expect(r.rows[0]).not.toHaveProperty('owner')
    expect(r.rows[0]).not.toHaveProperty('$$ts')
    const days = (await call(c, 'list_records', { table: 'days' })).structuredContent as Record<string, any>
    expect(days.rows[0].id).toBe('#day:2026-11-04')
    expect((await call(c, 'list_records', { table: 'rahasia' })).isError).toBe(true)
  })

  it('tabel yang belum dikenal server (skema baru belum sinkron) dianggap kosong', async () => {
    const c = sample()
    const r = (await call(c, 'list_records', { table: 'claims' })).structuredContent as Record<string, any>
    expect(r.count).toBe(0)
  })

  it('baris milik akun lain diabaikan', async () => {
    const c = sample()
    c.data.tasks.push(c.cloud(task('tsk_lain', '2026-11-05', true), 'orang@lain.id'))
    const r = (await call(c, 'list_records', { table: 'tasks' })).structuredContent as Record<string, any>
    expect(r.rows.map((x: { id: string }) => x.id)).not.toContain('tsk_lain')
  })

  it('get_training_plan memakai algoritma app: bench 60×8×3 → naik 62,5 kg', async () => {
    const c = sample()
    const p = (await call(c, 'get_training_plan')).structuredContent as Record<string, any>
    const bench = p.strength.find((s: { exercise: string }) => s.exercise === 'Bench press')
    expect(bench.next).toMatchObject({ action: 'naik', kg: 62.5 })
    expect(p.readiness).toBe('normal')
    expect(p.run.targetKm).toBeGreaterThan(0)
  })
})

describe('jadwal terpadu', () => {
  const cloud = () =>
    fakeCloud({
      days: [
        { id: '#day:2026-11-05', date: '2026-11-05', type: 'stase', sleepNight: 6, nap: 0, workEnd: null, note: '', updatedAt: 1 },
        { id: '#day:2026-11-06', date: '2026-11-06', type: 'jaga', sleepNight: null, nap: 0, workEnd: null, note: '', updatedAt: 1 },
      ],
      tentirSessions: [
        {
          id: 'tnt_1',
          student: 'AB',
          topic: 'Anatomi',
          date: '2026-11-05',
          start: '17.00',
          hours: 2,
          fee: 170_000,
          paid: false,
          transactionId: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      plannedWorkouts: [
        { id: '#plw:2026-11-05:beban', date: '2026-11-05', kind: 'beban', start: '16.30', minutes: 60, source: 'auto', updatedAt: 1 },
        {
          id: '#plw:2026-11-06:lari',
          date: '2026-11-06',
          kind: 'lari',
          run: { type: 'easy', km: 4 },
          start: '16.30',
          minutes: 35,
          source: 'auto',
          updatedAt: 1,
        },
      ],
    })

  it('get_schedule: satu linimasa per hari, bentrok & hari jaga ditandai, tipe hari diperkirakan', async () => {
    const r = (await call(cloud(), 'get_schedule', { from: '2026-11-05', to: '2026-11-07' })).structuredContent as Record<string, any>
    expect(r.days.map((d: { dayType: string }) => d.dayType)).toEqual(['stase', 'jaga', 'pasca'])
    expect(r.days[2].dayTypeSet).toBe(false)
    const [thu, fri] = r.days
    expect(thu.items.map((i: { source: string }) => i.source)).toEqual(expect.arrayContaining(['ritme', 'tentir', 'latihan', 'tidur']))
    expect(thu.items.find((i: { source: string }) => i.source === 'tentir')).toMatchObject({
      time: '17.00',
      until: '19.00',
      title: 'Tentir AB',
    })
    expect(thu.conflicts).toEqual(['Latihan beban 16.30 bentrok dengan Tentir AB 17.00.'])
    expect(thu.bedtime).toMatch(/^\d\d\.\d\d$/)
    expect(fri.items.find((i: { source: string }) => i.source === 'latihan').warn).toMatch(/Hari jaga/)
    expect(fri.bedtime).toBeNull()
  })

  it('get_schedule menolak rentang > 14 hari; get_training_plan memuat sesi terjadwal minggu ini', async () => {
    const c = cloud()
    expect((await call(c, 'get_schedule', { from: '2026-11-01', to: '2026-11-20' })).isError).toBe(true)
    const p = (await call(c, 'get_training_plan')).structuredContent as Record<string, any>
    expect(p.schedule).toEqual([
      { date: '2026-11-05', start: '16.30', minutes: 60, title: 'Latihan beban', source: 'auto', done: false },
      { date: '2026-11-06', start: '16.30', minutes: 35, title: 'Lari santai 4 km', source: 'auto', done: false },
    ])
    expect(p.scheduleSettings).toMatchObject({ strengthPerWeek: 3, timeStase: '16.30' })
  })

  it('propose sesi_latihan: jenis dibaca dari judul; jam wajib', async () => {
    const c = cloud()
    const ok = await call(c, 'propose', {
      summary: 'Latihan minggu depan',
      items: [
        { jenis: 'sesi_latihan', tanggal: '2026-11-09', jam: '16.30', judul: 'Beban · Atas', menit: 60 },
        { jenis: 'sesi_latihan', tanggal: '2026-11-10', jam: '5', judul: 'Lari kualitas 5 km' },
      ],
    })
    expect(ok.isError).toBeUndefined()
    expect(ok.content[0].text).toMatch(/Sesi latihan terjadwal: Sen, 9 Nov 16\.30 · Latihan beban · Atas · 60 mnt/)
    expect(ok.content[0].text).toMatch(/Sel, 10 Nov 05\.00 · Lari kualitas 5 km · 45 mnt/)
    const bad = await call(c, 'propose', { summary: 'x', items: [{ jenis: 'sesi_latihan', tanggal: '2026-11-09', judul: 'Beban' }] })
    expect(bad.isError).toBe(true)
    expect(bad.content[0].text).toMatch(/Jam mulai/)
  })
  it('propose ubah/hapus: id dari get_schedule, keadaan sebelum → sesudah; id asal-asalan ditolak', async () => {
    const c = cloud()
    c.data.events = [
      {
        id: 'evt_seminar',
        title: 'Seminar',
        date: '2026-11-07',
        start: '08.00',
        end: '10.00',
        kind: 'agenda',
        roleId: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'evt_rapat',
        title: 'Rapat angkatan',
        date: '2026-11-07',
        start: null,
        end: null,
        kind: 'agenda',
        roleId: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ].map((r) => c.cloud(r))
    const sched = (await call(c, 'get_schedule', { from: '2026-11-05', to: '2026-11-07' })).structuredContent as Record<string, any>
    expect(sched.days[0].items.find((i: { source: string }) => i.source === 'latihan').id).toBe('#plw:2026-11-05:beban')
    expect(sched.days[2].items.find((i: { source: string }) => i.source === 'agenda').id).toBe('evt_seminar')
    expect(sched.days[2].allDay).toEqual([{ id: 'evt_rapat', title: 'Rapat angkatan' }])

    const ok = await call(c, 'propose', {
      summary: 'Geser jadwal',
      items: [
        { jenis: 'ubah', objek: 'agenda', id: 'evt_seminar', jam: '13.00', sampai: '15.00' },
        { jenis: 'hapus', objek: 'sesi_latihan', id: '#plw:2026-11-05:beban' },
        { jenis: 'hapus', objek: 'jaga', tanggal: '2026-11-06' },
      ],
    })
    expect(ok.isError).toBeUndefined()
    expect(ok.content[0].text).toMatch(/Ubah agenda: Sab, 7 Nov 08\.00–10\.00 · Seminar → jam 13\.00–15\.00/)
    expect(ok.content[0].text).toMatch(/Hapus sesi latihan: Kam, 5 Nov 16\.30/)
    expect(ok.content[0].text).toMatch(/Hapus jaga: .*6 Nov/)
    expect(c.posted[0].rows[0]).toMatchObject({ status: 'menunggu' })

    const bad = await call(c, 'propose', { summary: 'x', items: [{ jenis: 'hapus', objek: 'agenda', id: 'evt_tebakan' }] })
    expect(bad.isError).toBe(true)
    expect(bad.content[0].text).toMatch(/tidak ditemukan/)
    const notJaga = await call(c, 'propose', { summary: 'x', items: [{ jenis: 'hapus', objek: 'jaga', tanggal: '2026-11-05' }] })
    expect(notJaga.content[0].text).toMatch(/bukan hari jaga/)
  })
  it('propose buku: katalog Perpustakaan lolos pratinjau; list_records books; tautan bukan https ditolak', async () => {
    const c = cloud()
    const ok = await call(c, 'propose', {
      summary: 'Katalog Ortopedi',
      items: [
        {
          jenis: 'buku',
          judul: 'Apley',
          sistem: 'Muskuloskeletal',
          stase: 'Ortopedi',
          jenis_buku: 'buku ajar',
          ukuran_mb: 48.2,
          drive_id: '1AbCdEfGhIjKlMn',
        },
        { jenis: 'buku', judul: 'Atlas EKG', jenis_buku: 'atlas', link: 'https://drive.google.com/file/d/xyz/view' },
      ],
    })
    expect(ok.isError).toBeUndefined()
    expect(ok.content[0].text).toMatch(/Apley · buku ajar · Muskuloskeletal · Ortopedi/)
    const bad = await call(c, 'propose', { summary: 'x', items: [{ jenis: 'buku', judul: 'A', link: 'http://x.y/z' }] })
    expect(bad.isError).toBe(true)
    const list = (await call(c, 'list_records', { table: 'books' })).structuredContent as { count: number }
    expect(list.count).toBe(0)
  })
  it('propose ubah/hapus kartu, catatan, transaksi, sesi tentir, habit; list_records flashcards tanpa gambar', async () => {
    const c = cloud()
    const base = { createdAt: 1, updatedAt: 1 }
    c.data.flashcards = [
      {
        id: 'crd_a',
        front: 'Fraktur Colles?',
        back: 'Distal radius',
        source: 'manual',
        due: '2026-11-05',
        interval: 0,
        ease: 2.5,
        reps: 0,
        lapses: 0,
        ...base,
      },
      {
        id: 'crd_img',
        front: 'EKG?',
        back: 'AF',
        frontImage: { type: 'image/png' },
        source: 'manual',
        due: '2026-11-05',
        interval: 0,
        ease: 2.5,
        reps: 0,
        lapses: 0,
        ...base,
      },
    ].map((r) => c.cloud(r))
    c.data.notes = [{ id: 'nte_a', text: 'Catatan lama', roleId: null, color: null, pinned: false, ...base }].map((r) => c.cloud(r))
    c.data.transactions = [
      { id: 'trx_a', amount: 50000, type: 'expense', categoryId: '#cat:makan', date: '2026-11-04', note: 'makan', ...base },
      {
        id: 'trx_t',
        amount: 85000,
        type: 'income',
        categoryId: '#cat:tentir',
        date: '2026-11-04',
        note: 'Tentir AB',
        tentirSessionId: 'tnt_a',
        ...base,
      },
    ].map((r) => c.cloud(r))
    c.data.tentirSessions = [
      {
        id: 'tnt_a',
        student: 'AB',
        topic: 'Fraktur',
        date: '2026-11-04',
        start: null,
        hours: 1,
        fee: 85000,
        paid: true,
        transactionId: 'trx_t',
        ...base,
      },
    ].map((r) => c.cloud(r))

    const list = (await call(c, 'list_records', { table: 'flashcards' })).structuredContent as { rows: Record<string, unknown>[] }
    expect(list.rows.find((r) => r.id === 'crd_img')).toMatchObject({ hasImage: true })
    expect(list.rows.every((r) => !('frontImage' in r))).toBe(true)

    const ok = await call(c, 'propose', {
      summary: 'Rapikan',
      items: [
        { jenis: 'ubah', objek: 'kartu', id: 'crd_a', belakang: 'Radius distal, dorsal' },
        { jenis: 'ubah', objek: 'catatan', id: 'nte_a', sematkan: 'ya' },
        { jenis: 'ubah', objek: 'transaksi', id: 'trx_a', jumlah: '75000' },
        { jenis: 'hapus', objek: 'sesi_tentir', id: 'tnt_a' },
        { jenis: 'ubah', objek: 'habit', id: '#habit:pasca-walk', aktif: 'tidak' },
      ],
    })
    expect(ok.isError).toBeUndefined()
    expect(ok.content[0].text).toMatch(/Ubah kartu/)
    expect(ok.content[0].text).toMatch(/Hapus sesi tentir/)
    expect(ok.content[0].text).toMatch(/dinonaktifkan/)

    for (const item of [
      { jenis: 'hapus', objek: 'kartu', id: 'crd_img' },
      { jenis: 'hapus', objek: 'transaksi', id: 'trx_t' },
      { jenis: 'hapus', objek: 'habit', id: '#habit:pasca-walk' },
      { jenis: 'ubah', objek: 'kartu', id: 'crd_tebakan', depan: 'x' },
    ]) {
      const bad = await call(c, 'propose', { summary: 'x', items: [item] })
      expect(bad.isError, JSON.stringify(item)).toBe(true)
    }
  })
})

describe('propose', () => {
  it('menyimpan usulan untuk pemilik (owner & realmId) dengan status menunggu', async () => {
    const c = sample()
    const r = await call(c, 'propose', {
      summary: 'Belajar besok',
      items: [
        { jenis: 'tugas', judul: '40 soal muskuloskeletal', tanggal: '2026-11-06', peran: 'ukmppd' },
        { jenis: 'jaga', tanggal: '2026-11-08' },
      ],
    })
    expect(r.isError).toBeUndefined()
    expect(r.content[0].text).toMatch(/tersimpan \(2 item\)/)
    expect(c.posted).toHaveLength(1)
    expect(c.posted[0].table).toBe('proposals')
    expect(c.posted[0].rows[0]).toMatchObject({
      owner: OWNER,
      realmId: OWNER,
      status: 'menunggu',
      source: 'claude',
      summary: 'Belajar besok',
    })
    expect(String(c.posted[0].rows[0].id)).toMatch(/^prp_/)
  })

  it('kartu ulasan UKMPPD: tersimpan sebagai usulan; kartu tanpa belakang ditolak', async () => {
    const c = sample()
    const ok = await call(c, 'propose', {
      summary: 'Kartu kardio',
      items: [{ jenis: 'kartu', depan: 'Tanda khas stenosis aorta?', belakang: 'Murmur ejeksi sistolik.', sistem: 'Kardiovaskular' }],
    })
    expect(ok.isError).toBeUndefined()
    expect(ok.content[0].text).toMatch(/Kartu ulasan: Tanda khas stenosis aorta\? · Kardiovaskular/)
    const bad = await call(c, 'propose', { summary: 'x', items: [{ jenis: 'kartu', depan: 'Hanya depan' }] })
    expect(bad.isError).toBe(true)
  })

  it('catatan harian: ditandai otomatis; tidak boleh dicampur item lain; tanggal depan ditolak', async () => {
    const c = sample()
    const ok = await call(c, 'propose', {
      summary: 'Catatan hari ini',
      items: [{ jenis: 'harian', tidur: '23.30–05.00', qailulah: '45 menit', mutabaah: ['Tilawah'], mood: 'berat' }],
    })
    expect(ok.isError).toBeUndefined()
    expect(ok.content[0].text).toMatch(/langsung tercatat/)
    expect(ok.content[0].text).toMatch(/tidur 5,5 j · qailulah 0,75 j · Tilawah · suasana berat/)
    expect(c.posted.at(-1)!.rows[0]).toMatchObject({ auto: true, status: 'menunggu' })
    const mixed = await call(c, 'propose', {
      summary: 'Campur',
      items: [
        { jenis: 'harian', mood: 'baik' },
        { jenis: 'tugas', judul: 'Baca', tanggal: '2026-11-06' },
      ],
    })
    expect(mixed.isError).toBe(true)
    expect(mixed.content[0].text).toMatch(/terpisah/)
    const future = await call(c, 'propose', { summary: 'x', items: [{ jenis: 'harian', tanggal: '2026-11-09', mood: 'baik' }] })
    expect(future.isError).toBe(true)
  })

  it('keuangan: pemasukan, pengeluaran (kategori sendiri), utang baru, cicilan & setoran ke yang sudah ada', async () => {
    const c = fakeCloud({
      categories: [
        { id: 'cat_kopi', name: 'Kopi', icon: 'tag', color: '#7c4a2d', kind: 'expense', builtIn: false, createdAt: 1, updatedAt: 1 },
      ],
      debts: [{ id: 'dbt_1', name: 'Pinjaman kakak', initial: 3_000_000, targetDate: null, payments: [], createdAt: 1, updatedAt: 1 }],
      savings: [
        {
          id: 'sav_1',
          name: 'Dana jembatan',
          kind: 'jembatan',
          target: 15_000_000,
          targetDate: null,
          deposits: [],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    })
    const r = await call(c, 'propose', {
      summary: 'Keuangan minggu ini',
      items: [
        { jenis: 'pemasukan', jumlah: 1_500_000, tanggal: '2026-11-01', catatan: 'kiriman ortu' },
        { jenis: 'pengeluaran', jumlah: '18rb', kategori: 'kopi', catatan: 'kopi pagi' },
        { jenis: 'utang', judul: 'Cicilan laptop', jumlah: 6_000_000, target: '2027-06-30' },
        { jenis: 'cicilan', judul: 'pinjaman kakak', jumlah: 500_000, tanggal: '2026-11-05' },
        { jenis: 'setoran', judul: 'Dana jembatan', jumlah: 1_000_000 },
      ],
    })
    expect(r.isError).toBeUndefined()
    const text = r.content[0].text as string
    expect(text).toMatch(/tersimpan \(5 item\)/)
    expect(text).toMatch(/Pemasukan: Min, 1 Nov · \+Rp1\.500\.000 · Kiriman & gaji · kiriman ortu/)
    expect(text).toMatch(/Pengeluaran: .*−Rp18\.000 · Kopi · kopi pagi/)
    expect(text).toMatch(/Utang baru: Cicilan laptop · Rp6\.000\.000 · lunas 30 Juni 2027/)
    expect(text).toMatch(/Cicilan utang: .*Pinjaman kakak · Rp500\.000/)
    expect(text).toMatch(/Setoran tabungan: .*Dana jembatan · Rp1\.000\.000/)
  })

  it('keuangan: utang tidak dikenal atau kategori salah → ditolak dengan daftar yang ada', async () => {
    const c = fakeCloud({
      debts: [{ id: 'dbt_1', name: 'Pinjaman kakak', initial: 3_000_000, targetDate: null, payments: [], createdAt: 1, updatedAt: 1 }],
    })
    const r = await call(c, 'propose', {
      summary: 'Bayar',
      items: [
        { jenis: 'cicilan', judul: 'Pinjaman teman', jumlah: 200_000 },
        { jenis: 'pengeluaran', jumlah: 50_000, kategori: 'Skincare' },
      ],
    })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/item 1: Utang "Pinjaman teman" tidak ditemukan \(yang ada: Pinjaman kakak\)/)
    expect(r.content[0].text).toMatch(/item 2: Kategori "Skincare" tidak ada untuk pengeluaran \(pilih: Makan/)
    expect(c.posted).toHaveLength(0)
  })

  it('item bermasalah atau mirip identitas pasien → tidak ada yang disimpan, Claude diberi tahu', async () => {
    const c = sample()
    const r = await call(c, 'propose', {
      summary: 'Follow up',
      items: [
        { jenis: 'tugas', judul: 'Follow up Tn. Budi bed 4', tanggal: '2026-11-06' },
        { jenis: 'tugas', judul: 'Tanpa tanggal' },
      ],
    })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/item 1: mirip identitas pasien/)
    expect(r.content[0].text).toMatch(/item 2:/)
    expect(c.posted).toHaveLength(0)
  })
})
