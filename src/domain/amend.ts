/**
 * Usulan UBAH / HAPUS dari Claude: mengacu pada baris yang sudah ada lewat tabel + id (dari list_records).
 * Tetap lewat halaman Usulan; item hapus tidak tercentang otomatis dan hasilnya bisa diurungkan.
 */

export type AmendTable = 'tugas' | 'agenda' | 'sesi_latihan' | 'kartu' | 'catatan' | 'transaksi' | 'sesi_tentir' | 'habit' | 'jaga'

export interface AmendSpec {
  /** Nama tabel Dexie / list_records. */
  dexie: string
  label: string
  /** Boleh dihapus? Habit tidak: dinonaktifkan lewat ubah aktif=tidak. */
  deletable: boolean
  /** Kolom yang boleh diubah (nama kolom usulan). */
  columns: string[]
  /** Judul ringkas satu baris untuk pratinjau. */
  titleOf: (row: Record<string, unknown>) => string
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const clip = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n)}…` : s)
const dmy = (d: unknown) => (typeof d === 'string' ? d : '')

export const AMEND_TABLES: Record<AmendTable, AmendSpec> = {
  tugas: {
    dexie: 'tasks',
    label: 'Tugas',
    deletable: true,
    columns: ['judul', 'tanggal', 'peran', 'penting', 'tuntas', 'ukuran'],
    titleOf: (r) => `${clip(str(r.title))} (${dmy(r.date)})`,
  },
  agenda: {
    dexie: 'events',
    label: 'Agenda',
    deletable: true,
    columns: ['judul', 'tanggal', 'jam', 'sampai', 'peran'],
    titleOf: (r) => `${clip(str(r.title))} (${dmy(r.date)}${r.start ? ` ${str(r.start)}` : ''})`,
  },
  sesi_latihan: {
    dexie: 'plannedWorkouts',
    label: 'Sesi latihan terjadwal',
    deletable: true,
    columns: ['tanggal', 'jam', 'menit'],
    titleOf: (r) => `${str(r.kind) === 'lari' ? 'Lari' : 'Beban'} ${dmy(r.date)} ${str(r.start)}`,
  },
  kartu: {
    dexie: 'flashcards',
    label: 'Kartu ulasan',
    deletable: true,
    columns: ['depan', 'belakang', 'sistem'],
    titleOf: (r) => clip(str(r.front), 80),
  },
  catatan: {
    dexie: 'notes',
    label: 'Catatan',
    deletable: true,
    columns: ['teks', 'peran', 'sematkan'],
    titleOf: (r) => clip(str(r.text).split('\n')[0], 80),
  },
  transaksi: {
    dexie: 'transactions',
    label: 'Transaksi',
    deletable: true,
    columns: ['jumlah', 'tanggal', 'kategori', 'catatan'],
    titleOf: (r) =>
      `${dmy(r.date)} · ${r.type === 'income' ? '+' : '−'}Rp${Number(r.amount ?? 0).toLocaleString('id-ID')}${r.note ? ` · ${clip(str(r.note), 40)}` : ''}`,
  },
  sesi_tentir: {
    dexie: 'tentirSessions',
    label: 'Sesi tentir',
    deletable: true,
    columns: ['murid', 'topik', 'tanggal', 'jam', 'lama_jam', 'jumlah', 'lunas'],
    titleOf: (r) => `${str(r.student)} · ${clip(str(r.topic) || 'tanpa topik', 40)} (${dmy(r.date)})`,
  },
  habit: {
    dexie: 'habits',
    label: 'Habit',
    deletable: false,
    columns: ['judul', 'hari', 'tipe_hari', 'menit', 'ukuran', 'peran', 'catatan', 'aktif'],
    titleOf: (r) => clip(str(r.name)),
  },
  jaga: {
    dexie: 'days',
    label: 'Jadwal jaga',
    deletable: true,
    columns: ['shift'],
    titleOf: (r) => `Jaga ${dmy(r.date)}${r.jagaShift ? ` (${str(r.jagaShift)})` : ''}`,
  },
}

export const AMEND_TABLE_KEYS = Object.keys(AMEND_TABLES) as AmendTable[]

const TABLE_ALIASES: Record<string, AmendTable> = {
  tugas: 'tugas',
  tasks: 'tugas',
  task: 'tugas',
  agenda: 'agenda',
  events: 'agenda',
  sesi_latihan: 'sesi_latihan',
  sesilatihan: 'sesi_latihan',
  plannedworkouts: 'sesi_latihan',
  jadwal_latihan: 'sesi_latihan',
  kartu: 'kartu',
  flashcards: 'kartu',
  catatan: 'catatan',
  notes: 'catatan',
  transaksi: 'transaksi',
  transactions: 'transaksi',
  sesi_tentir: 'sesi_tentir',
  tentirsessions: 'sesi_tentir',
  tentir: 'sesi_tentir',
  habit: 'habit',
  habits: 'habit',
  jaga: 'jaga',
}

export function parseAmendTable(v: string): AmendTable | null {
  return (
    TABLE_ALIASES[
      v
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
    ] ?? null
  )
}

/** Baris Dexie yang dirujuk item ubah/hapus: untuk jaga, id = tanggal. */
export const amendRowId = (table: AmendTable, id: string): string => (table === 'jaga' ? `#day:${id}` : id)

/** Baris yang boleh disentuh: transaksi dari sesi tentir hanya lewat sesi tentir; jaga hanya hari bertipe jaga. */
export function amendBlocked(table: AmendTable, row: Record<string, unknown>): string | null {
  if (table === 'transaksi' && row.tentirSessionId) return 'transaksi ini dari sesi tentir (ubah/hapus lewat sesi tentir-nya)'
  if (table === 'jaga' && row.type !== 'jaga') return 'tanggal itu bukan hari jaga'
  if (table === 'sesi_tentir' && row.packageId) return 'sesi paket: ubah lewat halaman Tentir'
  return null
}
