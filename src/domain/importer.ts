import type {
  CalendarEvent,
  Category,
  Chapter,
  DayType,
  Ingredient,
  ISODate,
  MealSlot,
  PlannedWorkout,
  RitmeSlot,
  RunType,
  Task,
  TransactionType,
  XpSize,
} from '../types'
import { DEFAULT_CATEGORIES, guessCategory, matchCategory, parseAmount } from './money'
import { parseIngredients } from './menu'
import { DAY_TYPES } from './dayType'
import { isWeekend, JAGA_HARI_KERJA_RANGE, JAGA_SHIFTS, jagaLabel, type JagaShift } from './jaga'
import { STUDY_SYSTEMS } from './study'
import { detectPatientIdentity } from './phi'
import { guessRole, matchRole, type RoleRef } from './quickCapture'
import { normalizeClock } from './ritme'
import { plannedTitle } from './schedule'
import { addDays, formatDateLong, formatDateShort, isValidISODate, MONTH_NAMES, parseClock } from './time'

export type ImportKind =
  | 'ritme'
  | 'habit'
  | 'tugas'
  | 'jaga'
  | 'agenda'
  | 'stase'
  | 'menu'
  | 'transaksi'
  | 'utang'
  | 'cicilan'
  | 'setoran'
  | 'kartu'
  | 'sesi'
  | 'harian'
  | 'ubah'
  | 'hapus'

export const IMPORT_KINDS: ImportKind[] = [
  'ritme',
  'habit',
  'tugas',
  'jaga',
  'agenda',
  'stase',
  'menu',
  'transaksi',
  'utang',
  'cicilan',
  'setoran',
  'kartu',
  'sesi',
  'harian',
  'ubah',
  'hapus',
]

export const IMPORT_KIND_LABELS: Record<ImportKind, string> = {
  ritme: 'Ritme harian',
  habit: 'Habit / latihan',
  tugas: 'Tugas',
  jaga: 'Jadwal jaga',
  agenda: 'Agenda',
  stase: 'Stase',
  menu: 'Menu makan',
  transaksi: 'Pemasukan / pengeluaran',
  utang: 'Utang baru',
  cicilan: 'Cicilan utang',
  setoran: 'Setoran tabungan',
  kartu: 'Kartu ulasan',
  sesi: 'Sesi latihan terjadwal',
  harian: 'Catatan harian',
  ubah: 'Ubah data',
  hapus: 'Hapus data',
}

/** Data yang sudah ada dan boleh diubah/dihapus lewat usulan. Jaga hanya bisa dihapus (jaga baru = item "jaga"). */
export type EditTarget = 'agenda' | 'tugas' | 'sesi' | 'jaga'

export const EDIT_TARGET_LABELS: Record<EditTarget, string> = {
  agenda: 'agenda',
  tugas: 'tugas',
  sesi: 'sesi latihan',
  jaga: 'jaga',
}

/** Perubahan yang diusulkan; kolom yang tidak ada = tetap. `start`/`end` null = jam dikosongkan. */
export interface EditChanges {
  title?: string
  date?: ISODate
  start?: string | null
  end?: string | null
  roleId?: string | null
  important?: boolean
  minutes?: number
}

/** Data terkini untuk memeriksa item ubah/hapus (id harus ada) dan menampilkan keadaan sebelumnya. */
export interface EditRefs {
  events: Pick<CalendarEvent, 'id' | 'title' | 'date' | 'start' | 'end' | 'roleId'>[]
  tasks: Pick<Task, 'id' | 'title' | 'date' | 'roleId' | 'important' | 'done'>[]
  planned: Pick<PlannedWorkout, 'id' | 'date' | 'kind' | 'start' | 'minutes' | 'day' | 'run'>[]
  /** Tanggal yang bertipe jaga. */
  jaga: { date: ISODate; shift?: JagaShift | null }[]
}

export type ImportItem =
  | { kind: 'ritme'; dayType: DayType; slot: RitmeSlot }
  | {
      kind: 'habit'
      name: string
      weekdays: number[]
      dayTypes: DayType[]
      minutes: number | null
      size: XpSize
      roleId: string
      note?: string
    }
  | { kind: 'tugas'; title: string; date: ISODate; roleId: string; important: boolean }
  | { kind: 'jaga'; date: ISODate; shift?: JagaShift }
  | { kind: 'agenda'; title: string; date: ISODate; start: string | null; end: string | null; roleId: string | null }
  | { kind: 'stase'; name: string; start: ISODate; end: ISODate; masuk?: string; pulang?: string; weight: Chapter['weight'] }
  | {
      kind: 'menu'
      name: string
      source: 'masak' | 'beli'
      slots: MealSlot[]
      proteinG: number
      costRp: number
      ingredients: Ingredient[]
      bekal: boolean
      heavyCook: boolean
      place?: string
      note?: string
    }
  | { kind: 'transaksi'; type: TransactionType; amount: number; date: ISODate; categoryId: string; note: string }
  | { kind: 'utang'; name: string; amount: number; targetDate: ISODate | null }
  | { kind: 'cicilan'; name: string; amount: number; date: ISODate }
  /** `amount` negatif = penarikan. */
  | { kind: 'setoran'; name: string; amount: number; date: ISODate }
  /** Kartu ulasan UKMPPD (pengulangan berjarak). */
  | { kind: 'kartu'; front: string; back: string; system?: string; imageHint?: string }
  /** Catatan harian dari percakapan: tidur, habit, mutaba'ah, suasana hati. Diterapkan otomatis (bisa diurungkan). */
  | {
      kind: 'harian'
      date: ISODate
      sleepNight?: number
      nap?: number
      habits?: string[]
      mutabaah?: string[]
      mood?: 1 | 2 | 3
      note?: string
    }
  /** Sesi latihan yang diberi hari & jam (masuk jadwal terpadu). */
  | {
      kind: 'sesi'
      date: ISODate
      workout: 'beban' | 'lari'
      start: string
      minutes: number
      day?: string
      run?: { type: RunType; km: number }
    }
  /** Menghapus data yang ada. `id` = id baris (untuk jaga: tanggalnya); `before` = ringkasan baris itu saat diusulkan. */
  | { kind: 'hapus'; target: EditTarget; id: string; before: string }
  /** Mengubah data yang ada; hanya kolom di `changes` yang berubah. */
  | { kind: 'ubah'; target: Exclude<EditTarget, 'jaga'>; id: string; before: string; changes: EditChanges }

export interface ImportRow {
  /** Nomor baris di teks asli (CSV) atau urutan item (JSON), mulai 1. */
  line: number
  item?: ImportItem
  error?: string
  /** Alasan bila mirip identitas pasien: baris tidak boleh diimpor. */
  phi?: string
}

export interface ImportContext {
  roles: RoleRef[]
  today: ISODate
  /** Jenis untuk baris tanpa kolom `jenis`. */
  defaultKind?: ImportKind
  /** Kategori uang (bawaan + buatan sendiri). Kosong = kategori bawaan. */
  categories?: Category[]
  /** Nama utang & tabungan yang ada, untuk memeriksa cicilan/setoran sebelum disetujui. */
  debts?: string[]
  savings?: string[]
  /** Data terkini untuk item ubah/hapus. Tanpa ini item ubah/hapus ditolak. */
  records?: EditRefs
}

type Rec = Record<string, string>

// ---------- Kolom & nilai ----------

const COLUMN_ALIASES: Record<string, string> = {
  jenis: 'jenis',
  tipe: 'jenis',
  kategori: 'kategori',
  category: 'kategori',
  jumlah: 'jumlah',
  nominal: 'jumlah',
  amount: 'jumlah',
  total: 'jumlah',
  rp: 'jumlah',
  arah: 'arah',
  arus: 'arah',
  target: 'target',
  target_lunas: 'target',
  tenggat: 'target',
  jatuh_tempo: 'target',
  tipe_hari: 'tipe_hari',
  tipehari: 'tipe_hari',
  day_type: 'tipe_hari',
  tanggal: 'tanggal',
  tgl: 'tanggal',
  date: 'tanggal',
  hari: 'hari',
  days: 'hari',
  jam: 'jam',
  jam_mulai: 'jam',
  waktu: 'jam',
  mulai_jam: 'jam',
  sampai: 'sampai',
  jam_selesai: 'sampai',
  selesai_jam: 'sampai',
  judul: 'judul',
  nama: 'judul',
  kegiatan: 'judul',
  title: 'judul',
  peran: 'peran',
  role: 'peran',
  menit: 'menit',
  durasi: 'menit',
  ukuran: 'ukuran',
  xp: 'ukuran',
  penting: 'penting',
  shift: 'shift',
  sif: 'shift',
  depan: 'depan',
  pertanyaan: 'depan',
  front: 'depan',
  belakang: 'belakang',
  jawaban: 'belakang',
  back: 'belakang',
  sistem: 'sistem',
  system: 'sistem',
  bidang: 'sistem',
  perlu_gambar: 'perlu_gambar',
  gambar: 'perlu_gambar',
  catatan: 'catatan',
  tidur: 'tidur',
  tidur_malam: 'tidur',
  qailulah: 'qailulah',
  nap: 'qailulah',
  tidur_siang: 'qailulah',
  habit: 'habit_list',
  habits: 'habit_list',
  mutabaah: 'mutabaah',
  ibadah: 'mutabaah',
  mood: 'mood',
  suasana_hati: 'mood',
  perasaan: 'mood',
  keterangan: 'catatan',
  detail: 'catatan',
  mulai: 'mulai',
  selesai: 'selesai',
  masuk: 'masuk',
  pulang: 'pulang',
  bobot: 'bobot',
  kerja: 'kerja',
  sumber: 'sumber',
  beli_masak: 'sumber',
  waktu_makan: 'waktu_makan',
  makan: 'waktu_makan',
  protein: 'protein',
  protein_g: 'protein',
  biaya: 'biaya',
  harga: 'biaya',
  bahan: 'bahan',
  tempat: 'tempat',
  bekal: 'bekal',
  masak_lama: 'masak_lama',
  objek: 'objek',
  sasaran: 'objek',
  data: 'objek',
  id: 'id',
}

const normKey = (k: string) =>
  k
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z_]/g, '')

const KIND_ALIASES: Record<string, ImportKind> = {
  ritme: 'ritme',
  jadwal: 'ritme',
  jadwal_harian: 'ritme',
  jadwalharian: 'ritme',
  habit: 'habit',
  rutin: 'habit',
  latihan: 'habit',
  program: 'habit',
  tugas: 'tugas',
  task: 'tugas',
  todo: 'tugas',
  jaga: 'jaga',
  jaga_pagi: 'jaga',
  jaga_malam: 'jaga',
  jadwal_jaga: 'jaga',
  agenda: 'agenda',
  acara: 'agenda',
  event: 'agenda',
  ujian: 'agenda',
  kegiatan: 'agenda',
  stase: 'stase',
  rotasi: 'stase',
  menu: 'menu',
  makan: 'menu',
  makanan: 'menu',
  transaksi: 'transaksi',
  uang: 'transaksi',
  keuangan: 'transaksi',
  pemasukan: 'transaksi',
  masuk: 'transaksi',
  income: 'transaksi',
  pengeluaran: 'transaksi',
  keluar: 'transaksi',
  expense: 'transaksi',
  utang: 'utang',
  hutang: 'utang',
  pinjaman: 'utang',
  debt: 'utang',
  cicilan: 'cicilan',
  angsuran: 'cicilan',
  bayar_utang: 'cicilan',
  bayar_hutang: 'cicilan',
  pembayaran_utang: 'cicilan',
  setoran: 'setoran',
  tabungan: 'setoran',
  nabung: 'setoran',
  menabung: 'setoran',
  penarikan: 'setoran',
  tarik_tabungan: 'setoran',
  kartu: 'kartu',
  kartu_ulasan: 'kartu',
  flashcard: 'kartu',
  flashcards: 'kartu',
  sesi: 'sesi',
  harian: 'harian',
  catatan_harian: 'harian',
  log_harian: 'harian',
  checkin: 'harian',
  sesi_latihan: 'sesi',
  jadwal_latihan: 'sesi',
  workout: 'sesi',
  ubah: 'ubah',
  edit: 'ubah',
  ganti: 'ubah',
  pindah: 'ubah',
  hapus: 'hapus',
  delete: 'hapus',
  remove: 'hapus',
  batalkan: 'hapus',
}

const EDIT_TARGET_ALIASES: Record<string, EditTarget> = {
  agenda: 'agenda',
  acara: 'agenda',
  event: 'agenda',
  events: 'agenda',
  tugas: 'tugas',
  task: 'tugas',
  tasks: 'tugas',
  sesi: 'sesi',
  sesi_latihan: 'sesi',
  latihan: 'sesi',
  plannedworkouts: 'sesi',
  jaga: 'jaga',
}

/** Ringkasan satu baris data yang ada (keadaan sebelum diubah/dihapus). */
export function describeRecord(
  target: EditTarget,
  rec: EditRefs[keyof EditRefs][number],
  roleName: (id: string | undefined) => string,
): string {
  switch (target) {
    case 'agenda': {
      const e = rec as EditRefs['events'][number]
      return `${formatDateShort(e.date)}${e.start ? ` ${e.start}${e.end ? `–${e.end}` : ''}` : ''} · ${e.title}`
    }
    case 'tugas': {
      const t = rec as EditRefs['tasks'][number]
      return `${formatDateShort(t.date)} · ${t.title} · ${roleName(t.roleId)}${t.important ? ' · penting' : ''}${t.done ? ' · selesai' : ''}`
    }
    case 'sesi': {
      const p = rec as EditRefs['planned'][number]
      return `${formatDateShort(p.date)} ${p.start} · ${plannedTitle(p)} · ${p.minutes} mnt`
    }
    case 'jaga': {
      const j = rec as EditRefs['jaga'][number]
      return `${jagaLabel(j.shift ?? undefined)} ${formatDateShort(j.date)}`
    }
  }
}

function findRecord(refs: EditRefs, target: EditTarget, id: string) {
  switch (target) {
    case 'agenda':
      return refs.events.find((x) => x.id === id)
    case 'tugas':
      return refs.tasks.find((x) => x.id === id)
    case 'sesi':
      return refs.planned.find((x) => x.id === id)
    case 'jaga':
      return refs.jaga.find((x) => x.date === id)
  }
}

/** Kolom ubah/hapus → item. Id wajib cocok dengan data terkini supaya Claude tidak menebak. */
function editRow(kind: 'ubah' | 'hapus', r: Rec, ctx: ImportContext): { items?: ImportItem[]; error?: string } {
  const target = EDIT_TARGET_ALIASES[normKey(r.objek ?? '')]
  if (!target)
    return {
      error: `${kind === 'ubah' ? 'Ubah' : 'Hapus'} butuh "objek": agenda, tugas, sesi_latihan${kind === 'hapus' ? ', atau jaga' : ''}.`,
    }
  if (!ctx.records) return { error: 'Ubah/hapus hanya bisa lewat usulan Claude (butuh data terkini).' }
  const roleName = (id: string | undefined) => ctx.roles.find((x) => x.id === id)?.name ?? 'Koas'
  if (target === 'jaga') {
    if (kind === 'ubah')
      return { error: 'Jaga tidak diubah: hapus jaga lama lalu kirim item "jaga" baru (untuk ganti shift cukup item "jaga").' }
    const date = parseDate(r.tanggal ?? r.id ?? '', ctx.today)
    if (!date) return { error: 'Hapus jaga butuh "tanggal" (YYYY-MM-DD).' }
    const rec = findRecord(ctx.records, 'jaga', date)
    if (!rec) return { error: `Tanggal ${date} bukan hari jaga.` }
    return { items: [{ kind, target, id: date, before: describeRecord('jaga', rec, roleName) }] }
  }
  const id = (r.id ?? '').trim()
  if (!id) return { error: `"id" ${EDIT_TARGET_LABELS[target]} wajib (lihat list_records atau get_schedule).` }
  const rec = findRecord(ctx.records, target, id)
  if (!rec) return { error: `${EDIT_TARGET_LABELS[target]} dengan id "${id}" tidak ditemukan.` }
  const before = describeRecord(target, rec, roleName)
  if (kind === 'hapus') return { items: [{ kind, target, id, before }] }

  const changes: EditChanges = {}
  const has = (k: string) => k in r
  if (has('tanggal')) {
    const date = parseDate(r.tanggal, ctx.today)
    if (!date) return { error: `Tanggal "${r.tanggal}" tidak dikenali (contoh 2026-11-12).` }
    changes.date = date
  }
  if (target !== 'sesi' && has('judul')) {
    const title = r.judul.trim()
    if (!title) return { error: 'Judul baru kosong.' }
    changes.title = title
  }
  if (target !== 'sesi' && has('peran')) {
    const roleId = r.peran.trim() ? matchRole(r.peran, ctx.roles) : null
    if (r.peran.trim() && !roleId) return { error: `Peran "${r.peran}" tidak dikenal.` }
    if (!roleId && target === 'tugas') return { error: 'Tugas harus punya peran.' }
    changes.roleId = roleId
  }
  if (target !== 'tugas' && has('jam')) {
    const start = r.jam.trim() ? normalizeClock(r.jam) : null
    if (r.jam.trim() && !start) return { error: `Jam "${r.jam}" tidak dikenali (contoh 08.00).` }
    if (!start && target === 'sesi') return { error: 'Sesi latihan harus punya jam mulai.' }
    changes.start = start
  }
  if (target === 'agenda' && has('sampai')) {
    const end = r.sampai.trim() ? normalizeClock(r.sampai) : null
    if (r.sampai.trim() && !end) return { error: `Jam selesai "${r.sampai}" tidak dikenali.` }
    changes.end = end
  }
  if (target === 'tugas' && has('penting')) changes.important = yes(r.penting)
  if (target === 'sesi' && has('menit')) {
    const m = Math.round(Number(r.menit.replace(',', '.').replace(/[^\d.]/g, '')))
    if (!(m >= 10 && m <= 240)) return { error: `Lama "${r.menit}" tidak valid (10–240 menit).` }
    changes.minutes = m
  }
  if (!Object.keys(changes).length)
    return {
      error: `Tidak ada yang diubah. Kolom untuk ${EDIT_TARGET_LABELS[target]}: ${
        target === 'agenda'
          ? 'judul, tanggal, jam, sampai, peran'
          : target === 'tugas'
            ? 'judul, tanggal, peran, penting'
            : 'tanggal, jam, menit'
      }.`,
    }
  return { items: [{ kind, target, id, before, changes }] }
}

/** Ringkasan perubahan: "tanggal 15 Des · jam 09.00–11.00". */
export function describeChanges(c: EditChanges, roleName: (id: string | undefined) => string): string {
  return [
    c.title !== undefined && `judul “${c.title}”`,
    c.date && `tanggal ${formatDateShort(c.date)}`,
    c.start !== undefined && (c.start ? `jam ${c.start}${c.end ? `–${c.end}` : ''}` : 'tanpa jam'),
    c.start === undefined && c.end !== undefined && (c.end ? `selesai ${c.end}` : 'tanpa jam selesai'),
    c.roleId !== undefined && (c.roleId ? `peran ${roleName(c.roleId)}` : 'tanpa peran'),
    c.important !== undefined && (c.important ? 'penting' : 'tidak penting'),
    c.minutes !== undefined && `${c.minutes} mnt`,
  ]
    .filter(Boolean)
    .join(' · ')
}

const INCOME_KIND = /^(pemasukan|masuk|income)$/
const EXPENSE_KIND = /^(pengeluaran|keluar|expense)$/

/** Nominal: angka (500000) atau teks ("500rb", "1,5jt", "Rp150.000"). Tanda minus dicatat terpisah. */
function amountOf(value: string | undefined): { amount: number; negative: boolean } | null {
  const v = (value ?? '').trim()
  if (!v) return null
  const negative = /^[-−]/.test(v)
  const plain = v.replace(/^[-+−]\s*/, '')
  // Angka polos dari JSON/CSV dipakai apa adanya (bukan "25 = 25rb" seperti Catat cepat).
  const amount = /^\d+$/.test(plain) ? Number(plain) : parseAmount(plain)
  return amount && amount > 0 && Number.isSafeInteger(amount) ? { amount, negative } : null
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const DAY_TYPE_ALIASES: Record<string, DayType> = {
  stase: 'stase',
  dinas: 'stase',
  kerja: 'stase',
  jaga: 'jaga',
  jaga_malam: 'jaga',
  pasca: 'pasca',
  pasca_jaga: 'pasca',
  pascajaga: 'pasca',
  libur: 'libur',
  off: 'libur',
}

const WEEKDAY_WORDS: Record<string, number> = {
  min: 0,
  minggu: 0,
  ahad: 0,
  sun: 0,
  sunday: 0,
  sen: 1,
  senin: 1,
  mon: 1,
  monday: 1,
  sel: 2,
  selasa: 2,
  tue: 2,
  tuesday: 2,
  rab: 3,
  rabu: 3,
  wed: 3,
  wednesday: 3,
  kam: 4,
  kamis: 4,
  thu: 4,
  thursday: 4,
  jum: 5,
  jumat: 5,
  fri: 5,
  friday: 5,
  sab: 6,
  sabtu: 6,
  sat: 6,
  saturday: 6,
}

const yes = (v: string) => /^(ya|y|yes|true|1|penting|!+)$/i.test(v.trim())

/** "Sen, Rab, Jum" · "Senin-Jumat" · "setiap hari" → hari dalam minggu (kosong = setiap hari). */
export function parseWeekdays(value: string): number[] | null {
  const v = value.trim().toLowerCase()
  if (!v || /^(setiap|tiap|semua)\s*hari$|^harian$|^daily$/.test(v)) return []
  const result = new Set<number>()
  for (const part of v.split(/[,;/&+]|\s+dan\s+|\s+/).filter(Boolean)) {
    const range = /^([a-z]+)[–-]([a-z]+)$/.exec(part)
    if (range) {
      const a = WEEKDAY_WORDS[range[1]]
      const b = WEEKDAY_WORDS[range[2]]
      if (a === undefined || b === undefined) return null
      // Urutan Senin..Minggu agar "Sen-Min" mencakup seminggu.
      const order = [1, 2, 3, 4, 5, 6, 0]
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      if (ia > ib) return null
      for (let i = ia; i <= ib; i++) result.add(order[i])
      continue
    }
    const d = WEEKDAY_WORDS[part.replace(/[^a-z]/g, '')]
    if (d === undefined) return null
    result.add(d)
  }
  return [...result].sort((x, y) => x - y)
}

const MONTHS = MONTH_NAMES.map((m) => m.toLowerCase())

/** "2026-11-12" · "12/11/2026" · "12-11" · "12 Nov 2026" · "12 november" → ISO. Tahun kosong = tahun ini. */
export function parseDate(value: string, today: ISODate): ISODate | null {
  const v = value.trim().toLowerCase()
  if (isValidISODate(v)) return v
  const year = Number(today.slice(0, 4))
  let d: number
  let m: number
  let y: number
  let match: RegExpExecArray | null
  if ((match = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(v))) {
    d = Number(match[1])
    m = Number(match[2])
    y = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : year
  } else if ((match = /^(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{4}))?$/.exec(v))) {
    d = Number(match[1])
    const idx = MONTHS.findIndex((name) => name.startsWith(match![2].slice(0, 3)))
    if (idx < 0) return null
    m = idx + 1
    y = match[3] ? Number(match[3]) : year
  } else return null
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return isValidISODate(iso) ? iso : null
}

function parseDayTypes(value: string): DayType[] | null {
  const v = value.trim().toLowerCase()
  if (/^(semua|setiap|all)/.test(v)) return [...DAY_TYPES]
  const out: DayType[] = []
  for (const part of v
    .split(/[,;/&+]|\s+dan\s+/)
    .map((p) => normKey(p))
    .filter(Boolean)) {
    const t = DAY_TYPE_ALIASES[part]
    if (!t) return null
    if (!out.includes(t)) out.push(t)
  }
  return out
}

// ---------- Format teks ----------

/** Pisah CSV/TSV dengan dukungan tanda kutip ("a, b"). */
export function parseDelimited(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n')
  const first = lines.split('\n').find((l) => l.trim()) ?? ''
  const delim = first.includes('\t') ? '\t' : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < lines.length; i++) {
    const c = lines[i]
    if (quoted) {
      if (c === '"' && lines[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === delim) {
      row.push(cell)
      cell = ''
    } else if (c === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  row.push(cell)
  rows.push(row)
  return rows
}

/** Ambil JSON dari balasan Claude (boleh dibungkus ```json … ```). */
function extractJson(text: string): unknown | undefined {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = (fenced ? fenced[1] : text).trim()
  if (!/^[[{]/.test(body)) return undefined
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}

const toRec = (o: Record<string, unknown>): Rec => {
  const r: Rec = {}
  for (const [k, v] of Object.entries(o)) {
    const key = COLUMN_ALIASES[normKey(k)]
    if (!key || v == null) continue
    r[key] = Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'ya' : '') : String(v)
  }
  return r
}

// ---------- Catatan harian ----------

const toQuarter = (h: number) => Math.round(h * 4) / 4

/** "5,5" / "5.5 jam" / "330 menit" → jam; "23.30–05.00" → selisihnya (melewati tengah malam). */
export function parseSleepHours(v: string): number | null {
  const range = v.match(/(\d{1,2}[.:]\d{2})\s*(?:-|–|—|s\.?d\.?|sampai)\s*(\d{1,2}[.:]\d{2})/i)
  if (range) {
    const a = parseClock(normalizeClock(range[1]) ?? '')
    const b = parseClock(normalizeClock(range[2]) ?? '')
    if (a == null || b == null) return null
    const h = ((b - a + 1440) % 1440) / 60
    return h > 0 && h <= 14 ? toQuarter(h) : null
  }
  const d = parseDuration(v)
  return d != null && d <= 14 ? d : null
}

/** "1" / "1,5 jam" / "45 menit" / "45 mnt" → jam (kelipatan 15 menit). */
export function parseDuration(v: string): number | null {
  const m = v
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:[.,]\d+)?)\s*(jam|j|h|menit|mnt|m)?$/)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  const hours = m[2] && /^m/.test(m[2]) ? n / 60 : n
  return Number.isFinite(hours) && hours >= 0 && hours <= 16 ? toQuarter(hours) : null
}

export function parseMood(v: string): 1 | 2 | 3 | null {
  const t = v.trim().toLowerCase()
  if (/^(1|berat|buruk|sedih|capek|lelah|down|😞|☹️|🙁)/.test(t)) return 1
  if (/^(2|biasa|lumayan|oke|ok|sedang|😐)/.test(t)) return 2
  if (/^(3|baik|senang|bagus|🙂|😊|😀)/.test(t)) return 3
  return null
}

// ---------- Baris → item ----------

function rowToItems(r: Rec, ctx: ImportContext): { items?: ImportItem[]; error?: string } {
  const kind = r.jenis ? KIND_ALIASES[normKey(r.jenis)] : ctx.defaultKind
  if (!kind) return { error: r.jenis ? `Jenis "${r.jenis}" tidak dikenal (pakai: ${IMPORT_KINDS.join(', ')}).` : 'Kolom "jenis" kosong.' }
  const title = (r.judul ?? '').trim()
  const role = (fallback: string | null) => (r.peran ? matchRole(r.peran, ctx.roles) : null) ?? guessRole(title, ctx.roles) ?? fallback

  switch (kind) {
    case 'ubah':
    case 'hapus':
      return editRow(kind, r, ctx)
    case 'ritme': {
      const types = parseDayTypes(r.tipe_hari ?? '')
      if (!types?.length) return { error: 'Ritme butuh "tipe_hari" (stase, jaga, pasca, libur, atau semua).' }
      const time = normalizeClock(r.jam ?? '')
      if (!time) return { error: `Jam "${r.jam ?? ''}" tidak dikenali (contoh 06.00).` }
      if (!title) return { error: 'Judul kegiatan kosong.' }
      const until = r.sampai ? normalizeClock(r.sampai) : null
      if (r.sampai && !until) return { error: `Jam selesai "${r.sampai}" tidak dikenali.` }
      const roleId = r.peran && /^(ibadah|-|tanpa)/i.test(r.peran.trim()) ? null : role(null)
      const slot: RitmeSlot = {
        time,
        title,
        ...(until ? { until } : {}),
        ...(r.catatan?.trim() ? { note: r.catatan.trim() } : {}),
        ...(roleId ? { roleId } : {}),
        ...(yes(r.kerja ?? '') || /^stase$/i.test(title) ? { work: true } : {}),
      }
      return { items: types.map((dayType) => ({ kind, dayType, slot })) }
    }
    case 'habit': {
      if (!title) return { error: 'Nama habit kosong.' }
      const weekdays = parseWeekdays(r.hari ?? '')
      if (!weekdays) return { error: `Hari "${r.hari}" tidak dikenali (contoh: Sen, Rab, Jum).` }
      const dayTypes = r.tipe_hari ? parseDayTypes(r.tipe_hari) : ['stase', 'libur']
      if (!dayTypes?.length) return { error: `Tipe hari "${r.tipe_hari}" tidak dikenali.` }
      const minutes = r.menit ? Math.round(Number(r.menit.replace(',', '.').replace(/[^\d.]/g, ''))) : null
      if (r.menit && !(minutes && minutes > 0 && minutes <= 600)) return { error: `Menit "${r.menit}" tidak valid.` }
      const size = (['kecil', 'sedang', 'besar'] as const).find((s) => s === (r.ukuran ?? '').trim().toLowerCase()) ?? 'sedang'
      return {
        items: [
          {
            kind,
            name: title,
            weekdays,
            dayTypes: dayTypes as DayType[],
            minutes,
            size,
            roleId: role('#role:pulih') as string,
            ...(r.catatan?.trim() ? { note: r.catatan.trim() } : {}),
          },
        ],
      }
    }
    case 'tugas': {
      if (!title) return { error: 'Judul tugas kosong.' }
      const date = parseDate(r.tanggal ?? '', ctx.today)
      if (!date) return { error: `Tanggal "${r.tanggal ?? ''}" tidak dikenali (contoh 2026-11-12 atau 12/11).` }
      return { items: [{ kind, title, date, roleId: role('#role:koas') as string, important: yes(r.penting ?? '') }] }
    }
    case 'jaga': {
      const date = parseDate(r.tanggal ?? '', ctx.today)
      if (!date) return { error: `Tanggal jaga "${r.tanggal ?? ''}" tidak dikenali.` }
      // Shift dari kolom "shift" atau dari jenis ("jaga pagi", "jaga_malam"); kosong = belum dipilih.
      const shiftText = normKey(`${r.shift ?? ''} ${r.jenis ?? ''}`)
      const parsed: JagaShift | undefined = /pagi/.test(shiftText) ? 'pagi' : /malam/.test(shiftText) ? 'malam' : undefined
      // Shift untuk Sabtu/Minggu dan tanggal merah; hari kerja biasa tanpa shift = 15.00–07.00.
      const shift = parsed ?? undefined
      return { items: [{ kind, date, ...(shift ? { shift } : {}) }] }
    }
    case 'agenda': {
      if (!title) return { error: 'Judul agenda kosong.' }
      const date = parseDate(r.tanggal ?? '', ctx.today)
      if (!date) return { error: `Tanggal "${r.tanggal ?? ''}" tidak dikenali (contoh 2026-11-12 atau 12/11).` }
      const start = r.jam ? normalizeClock(r.jam) : null
      if (r.jam && !start) return { error: `Jam "${r.jam}" tidak dikenali (contoh 08.00).` }
      const end = r.sampai ? normalizeClock(r.sampai) : null
      if (r.sampai && !end) return { error: `Jam selesai "${r.sampai}" tidak dikenali.` }
      return { items: [{ kind, title, date, start, end, roleId: role(null) }] }
    }
    case 'menu': {
      if (!title) return { error: 'Nama menu kosong.' }
      // Kolom "waktu" juga dipakai jam ritme; untuk menu, isinya nama waktu makan (bukan jam).
      const slotText = r.waktu_makan ?? (r.jam && !normalizeClock(r.jam) ? r.jam : '')
      const slots = parseSlots(slotText)
      if (!slots?.length) return { error: `Waktu makan "${slotText}" tidak dikenali (sarapan, siang, malam, snack).` }
      const ingredients = r.bahan ? parseIngredients(r.bahan) : []
      if (!ingredients) return { error: 'Format bahan: "Telur 2 butir; Dada ayam 150 g".' }
      const num = (v?: string) => Math.max(0, Math.round(Number((v ?? '').replace(/[^\d.,]/g, '').replace(',', '.')) || 0))
      let costRp = num(r.biaya)
      if (/rb|k$/i.test(r.biaya ?? '') && costRp < 1000) costRp *= 1000
      const source = /beli|warung|kantin|order/i.test(r.sumber ?? '') ? 'beli' : 'masak'
      return {
        items: [
          {
            kind,
            name: title,
            source,
            slots,
            proteinG: num(r.protein),
            costRp,
            ingredients: source === 'masak' ? ingredients : [],
            bekal: yes(r.bekal ?? ''),
            heavyCook: yes(r.masak_lama ?? ''),
            ...(r.tempat?.trim() ? { place: r.tempat.trim() } : {}),
            ...(r.catatan?.trim() ? { note: r.catatan.trim() } : {}),
          },
        ],
      }
    }
    case 'stase': {
      if (!title) return { error: 'Nama stase kosong.' }
      const start = parseDate(r.mulai ?? '', ctx.today)
      const end = parseDate(r.selesai ?? '', ctx.today)
      if (!start || !end) return { error: 'Stase butuh tanggal "mulai" dan "selesai".' }
      if (end < start) return { error: 'Tanggal selesai stase sebelum tanggal mulai.' }
      const masuk = r.masuk ? normalizeClock(r.masuk) : null
      const pulang = r.pulang ? normalizeClock(r.pulang) : null
      if ((r.masuk && !masuk) || (r.pulang && !pulang)) return { error: 'Jam masuk/pulang tidak dikenali.' }
      const weight = (['ringan', 'sedang', 'berat'] as const).find((w) => w === (r.bobot ?? '').trim().toLowerCase()) ?? 'sedang'
      return { items: [{ kind, name: title, start, end, weight, ...(masuk ? { masuk } : {}), ...(pulang ? { pulang } : {}) }] }
    }
    case 'transaksi': {
      const amt = amountOf(r.jumlah ?? r.biaya)
      if (!amt) return { error: `Jumlah "${r.jumlah ?? ''}" tidak dikenali (contoh 500000 atau "500rb").` }
      const jenis = normKey(r.jenis ?? '')
      const arah = normKey(r.arah ?? '')
      const type: TransactionType =
        INCOME_KIND.test(jenis) ||
        /^(masuk|pemasukan|income)/.test(arah) ||
        (!EXPENSE_KIND.test(jenis) && /^\+/.test((r.jumlah ?? '').trim()))
          ? 'income'
          : 'expense'
      const date = r.tanggal ? parseDate(r.tanggal, ctx.today) : ctx.today
      if (!date) return { error: `Tanggal "${r.tanggal}" tidak dikenali (contoh 2026-11-12 atau 12/11).` }
      const cats = ctx.categories ?? DEFAULT_CATEGORIES
      const note = (r.catatan ?? title).trim()
      let categoryId: string
      if (r.kategori?.trim()) {
        const found = matchCategory(r.kategori, type, cats)
        if (!found) {
          const names = cats.filter((c) => c.kind === type || c.kind === 'both').map((c) => c.name)
          return {
            error: `Kategori "${r.kategori}" tidak ada untuk ${type === 'income' ? 'pemasukan' : 'pengeluaran'} (pilih: ${names.join(', ')}).`,
          }
        }
        categoryId = found
      } else categoryId = guessCategory(note, type, cats)
      return { items: [{ kind, type, amount: amt.amount, date, categoryId, note }] }
    }
    case 'utang': {
      if (!title) return { error: 'Nama utang kosong (mis. "Pinjaman kakak").' }
      const amt = amountOf(r.jumlah ?? r.biaya)
      if (!amt) return { error: `Jumlah utang "${r.jumlah ?? ''}" tidak dikenali.` }
      const targetDate = r.target ? parseDate(r.target, ctx.today) : null
      if (r.target && !targetDate) return { error: `Target lunas "${r.target}" tidak dikenali (contoh 2027-06-30).` }
      return { items: [{ kind, name: title, amount: amt.amount, targetDate }] }
    }
    case 'sesi': {
      const date = parseDate(r.tanggal ?? '', ctx.today)
      if (!date) return { error: `Tanggal sesi "${r.tanggal ?? ''}" tidak dikenali (contoh 2026-11-12).` }
      const start = normalizeClock(r.jam ?? '')
      if (!start) return { error: `Jam mulai "${r.jam ?? ''}" tidak dikenali (contoh 16.30).` }
      // Jenis sesi dibaca dari judul: "Lari santai 5 km", "Beban · Atas".
      const text = `${title} ${r.catatan ?? ''}`
      const isRun = /\b(lari|run|jog|jogging)\b/i.test(text)
      const menit = r.menit ? Math.round(Number(r.menit.replace(',', '.').replace(/[^\d.]/g, ''))) : null
      if (r.menit && !(menit && menit >= 10 && menit <= 240)) return { error: `Lama "${r.menit}" tidak valid (10–240 menit).` }
      if (isRun) {
        const kmMatch = /(\d+(?:[.,]\d+)?)\s*km/i.exec(text)
        const km = kmMatch ? Number(kmMatch[1].replace(',', '.')) : 4
        if (!(km > 0 && km < 100)) return { error: 'Jarak lari tidak valid.' }
        const type: RunType = /kualitas|tempo|interval|cepat/i.test(text) ? 'kualitas' : /panjang|long/i.test(text) ? 'long' : 'easy'
        return { items: [{ kind, date, workout: 'lari', start, minutes: menit ?? Math.round((km * 7 + 8) / 5) * 5, run: { type, km } }] }
      }
      if (!title) return { error: 'Judul sesi kosong (mis. "Beban · Atas" atau "Lari santai 5 km").' }
      const day = ['Atas', 'Bawah', 'Push', 'Pull', 'Kaki'].find((d) => new RegExp(`\\b${d}\\b`, 'i').test(text))
      return { items: [{ kind, date, workout: 'beban', start, minutes: menit ?? 60, ...(day ? { day } : {}) }] }
    }
    case 'harian': {
      const date = r.tanggal ? parseDate(r.tanggal, ctx.today) : ctx.today
      if (!date) return { error: `Tanggal "${r.tanggal}" tidak dikenali.` }
      if (date > ctx.today) return { error: 'Catatan harian tidak boleh untuk tanggal yang belum datang.' }
      if (date < addDays(ctx.today, -7)) return { error: 'Catatan harian hanya untuk 7 hari terakhir.' }
      const sleepNight = r.tidur ? parseSleepHours(r.tidur) : undefined
      if (r.tidur && sleepNight == null) return { error: `Tidur "${r.tidur}" tidak dikenali (contoh 5,5 atau 23.30–05.00).` }
      const nap = r.qailulah ? parseDuration(r.qailulah) : undefined
      if (r.qailulah && nap == null) return { error: `Qailulah "${r.qailulah}" tidak dikenali (contoh 1 jam atau 45 menit).` }
      const list = (v?: string) =>
        (v ?? '')
          .split(/[,;\n]/)
          .map((x) => x.trim())
          .filter(Boolean)
      const mood = r.mood ? parseMood(r.mood) : undefined
      if (r.mood && !mood) return { error: `Suasana hati "${r.mood}" tidak dikenali (berat, biasa, atau baik).` }
      const habits = list(r.habit_list)
      const mutabaah = list(r.mutabaah)
      const note = (r.catatan ?? '').trim().slice(0, 200)
      if (sleepNight == null && nap == null && !habits.length && !mutabaah.length && !mood && !note)
        return { error: 'Catatan harian kosong: isi minimal tidur, qailulah, habit, mutabaah, mood, atau catatan.' }
      return {
        items: [
          {
            kind,
            date,
            ...(sleepNight != null ? { sleepNight } : {}),
            ...(nap != null ? { nap } : {}),
            ...(habits.length ? { habits } : {}),
            ...(mutabaah.length ? { mutabaah } : {}),
            ...(mood ? { mood } : {}),
            ...(note ? { note } : {}),
          },
        ],
      }
    }
    case 'kartu': {
      const front = (r.depan ?? '').trim()
      const back = (r.belakang ?? '').trim()
      if (!front || !back) return { error: 'Kartu butuh "depan" dan "belakang" (pertanyaan dan jawaban).' }
      if (front.length > 600 || back.length > 1200) return { error: 'Kartu terlalu panjang (depan maks. 600, belakang maks. 1200 huruf).' }
      const system = STUDY_SYSTEMS.find((x) => normKey(x) === normKey(r.sistem ?? ''))
      const imageHint = (r.perlu_gambar ?? '').trim().slice(0, 120)
      return { items: [{ kind, front, back, ...(system ? { system } : {}), ...(imageHint ? { imageHint } : {}) }] }
    }
    case 'cicilan':
    case 'setoran': {
      const what = kind === 'cicilan' ? 'utang' : 'tabungan'
      if (!title) return { error: `Nama ${what} kosong (sama dengan yang ada di Uang).` }
      const known = kind === 'cicilan' ? ctx.debts : ctx.savings
      const match = known?.find((n) => sameName(n, title))
      if (known && !match)
        return {
          error: `${what === 'utang' ? 'Utang' : 'Tabungan'} "${title}" tidak ditemukan${known.length ? ` (yang ada: ${known.join(', ')})` : ` (belum ada ${what})`}.`,
        }
      const amt = amountOf(r.jumlah ?? r.biaya)
      if (!amt) return { error: `Jumlah "${r.jumlah ?? ''}" tidak dikenali.` }
      const date = r.tanggal ? parseDate(r.tanggal, ctx.today) : ctx.today
      if (!date) return { error: `Tanggal "${r.tanggal}" tidak dikenali.` }
      const withdraw = kind === 'setoran' && (amt.negative || /^(penarikan|tarik)/.test(normKey(r.jenis ?? '')))
      return { items: [{ kind, name: match ?? title, amount: withdraw ? -amt.amount : amt.amount, date }] }
    }
  }
}

const SLOT_WORDS: Record<string, MealSlot> = {
  sarapan: 'sarapan',
  pagi: 'sarapan',
  breakfast: 'sarapan',
  snack: 'snack2',
  snack_pagi: 'snack1',
  snack_sore: 'snack2',
  selingan: 'snack2',
  siang: 'siang',
  makan_siang: 'siang',
  lunch: 'siang',
  malam: 'malam',
  makan_malam: 'malam',
  dinner: 'malam',
}

function parseSlots(value: string): MealSlot[] | null {
  if (!value.trim()) return ['siang', 'malam']
  const out: MealSlot[] = []
  for (const part of value
    .split(/[,;/&+]|\s+dan\s+/)
    .map((p) => normKey(p))
    .filter(Boolean)) {
    const slot = SLOT_WORDS[part]
    if (!slot) return null
    if (!out.includes(slot)) out.push(slot)
  }
  return out
}

/**
 * Teks yang ditempel (JSON dari Claude, sel Google Sheets, atau CSV) → baris pratinjau.
 * Tidak menulis apa pun; penulisan terjadi setelah pengguna menyetujui pratinjau.
 */
export function parseImport(text: string, ctx: ImportContext): ImportRow[] {
  if (!text.trim()) return []
  const json = extractJson(text)
  let records: { line: number; rec: Rec }[]
  if (json !== undefined) {
    const list = Array.isArray(json)
      ? json
      : Array.isArray((json as { items?: unknown }).items)
        ? (json as { items: unknown[] }).items
        : null
    if (!list) return [{ line: 1, error: 'JSON harus berupa daftar atau berisi "items".' }]
    records = list.map((o, i) => ({ line: i + 1, rec: o && typeof o === 'object' ? toRec(o as Record<string, unknown>) : {} }))
  } else {
    const rows = parseDelimited(text)
    const headerIdx = rows.findIndex((r) => r.some((c) => c.trim()))
    const header = rows[headerIdx].map((h) => COLUMN_ALIASES[normKey(h)] ?? '')
    if (!header.some(Boolean)) return [{ line: headerIdx + 1, error: 'Baris pertama harus nama kolom (mis. jenis, tanggal, judul).' }]
    records = rows
      .slice(headerIdx + 1)
      .map((cells, i) => ({ line: headerIdx + i + 2, cells }))
      .filter(({ cells }) => cells.some((c) => c.trim()))
      .map(({ line, cells }) => {
        const rec: Rec = {}
        header.forEach((key, j) => {
          if (key && cells[j]?.trim()) rec[key] = cells[j].trim()
        })
        return { line, rec }
      })
  }
  // Utang yang dibuat di kiriman yang sama boleh langsung dicicil ("utang baru + cicilan pertama").
  const newDebts = records
    .filter(({ rec }) => (rec.jenis ? KIND_ALIASES[normKey(rec.jenis)] : ctx.defaultKind) === 'utang' && rec.judul?.trim())
    .map(({ rec }) => rec.judul.trim())
  const rowCtx = ctx.debts && newDebts.length ? { ...ctx, debts: [...ctx.debts, ...newDebts] } : ctx
  const out: ImportRow[] = []
  for (const { line, rec } of records) {
    const phi = detectPatientIdentity([rec.judul, rec.catatan, rec.depan, rec.belakang].filter(Boolean).join(' · '))
    const { items, error } = rowToItems(rec, rowCtx)
    if (error || !items) out.push({ line, error: error ?? 'Baris tidak bisa dibaca.' })
    else for (const item of items) out.push({ line, item, ...(phi ? { phi } : {}) })
  }
  return out
}

/** Label jenis satu item: pemasukan/pengeluaran dan setoran/penarikan dibedakan. */
export function itemLabel(item: ImportItem): string {
  if (item.kind === 'transaksi') return item.type === 'income' ? 'Pemasukan' : 'Pengeluaran'
  if (item.kind === 'setoran') return item.amount < 0 ? 'Penarikan tabungan' : 'Setoran tabungan'
  if (item.kind === 'ubah') return `Ubah ${EDIT_TARGET_LABELS[item.target]}`
  if (item.kind === 'hapus') return `Hapus ${EDIT_TARGET_LABELS[item.target]}`
  return IMPORT_KIND_LABELS[item.kind]
}

/** Ringkasan satu item untuk pratinjau. */
export function describeItem(
  item: ImportItem,
  roleName: (id: string | undefined) => string,
  categoryName: (id: string) => string = defaultCategoryName,
): string {
  const days = (w: number[]) => (w.length ? w.map((d) => ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][d]).join(', ') : 'setiap hari')
  switch (item.kind) {
    case 'ritme':
      return `${item.slot.time}${item.slot.until ? `–${item.slot.until}` : ''} ${item.slot.title}${item.slot.roleId ? ` · ${roleName(item.slot.roleId)}` : ''}`
    case 'habit':
      return `${item.name} · ${days(item.weekdays)}${item.minutes ? ` · ${item.minutes} mnt` : ''} · ${roleName(item.roleId)}`
    case 'tugas':
      return `${formatDateShort(item.date)} · ${item.title} · ${roleName(item.roleId)}${item.important ? ' · penting' : ''}`
    case 'jaga':
      if (!isWeekend(item.date) && !item.shift) return `Jaga ${JAGA_HARI_KERJA_RANGE} ${formatDateShort(item.date)}`
      return `${jagaLabel(item.shift)}${item.shift ? ` ${JAGA_SHIFTS[item.shift].range}` : ' (shift belum dipilih)'} ${formatDateShort(item.date)}`
    case 'agenda':
      return `${formatDateShort(item.date)}${item.start ? ` ${item.start}${item.end ? `–${item.end}` : ''}` : ''} · ${item.title}`
    case 'menu':
      return `${item.name} · ${item.source} · ${item.proteinG} g · Rp${item.costRp.toLocaleString('id-ID')}`
    case 'stase':
      return `${item.name} · ${formatDateShort(item.start)} – ${formatDateShort(item.end)}${item.masuk || item.pulang ? ` · ${item.masuk ?? '?'}–${item.pulang ?? '?'}` : ''}`
    case 'transaksi':
      return `${formatDateShort(item.date)} · ${item.type === 'income' ? '+' : '−'}${rupiah(item.amount)} · ${categoryName(item.categoryId)}${item.note ? ` · ${item.note}` : ''}`
    case 'utang':
      return `${item.name} · ${rupiah(item.amount)}${item.targetDate ? ` · lunas ${formatDateLong(item.targetDate).replace(/^\S+ /, '')}` : ''}`
    case 'cicilan':
      return `${formatDateShort(item.date)} · ${item.name} · ${rupiah(item.amount)}`
    case 'setoran':
      return `${formatDateShort(item.date)} · ${item.name} · ${rupiah(Math.abs(item.amount))}`
    case 'sesi':
      return `${formatDateShort(item.date)} ${item.start} · ${plannedTitle({ kind: item.workout, day: item.day, run: item.run })} · ${item.minutes} mnt`
    case 'harian':
      return [
        formatDateShort(item.date),
        item.sleepNight != null && `tidur ${item.sleepNight.toLocaleString('id-ID')} j`,
        item.nap != null && `qailulah ${item.nap.toLocaleString('id-ID')} j`,
        item.habits?.length && item.habits.join(', '),
        item.mutabaah?.length && item.mutabaah.join(', '),
        item.mood && `suasana ${['berat', 'biasa', 'baik'][item.mood - 1]}`,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'hapus':
      return item.before
    case 'ubah':
      return `${item.before} → ${describeChanges(item.changes, roleName)}`
    case 'kartu':
      return `${item.front.length > 80 ? `${item.front.slice(0, 80)}…` : item.front}${item.system ? ` · ${item.system}` : ''}${item.imageHint ? ' · perlu gambar' : ''}`
  }
}

const rupiah = (n: number) => `Rp${n.toLocaleString('id-ID')}`
const defaultCategoryName = (id: string) => DEFAULT_CATEGORIES.find((c) => c.id === id)?.name ?? id.replace(/^#cat:/, '')
