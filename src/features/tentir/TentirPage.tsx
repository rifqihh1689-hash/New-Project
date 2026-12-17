import { ChevronDown, ChevronLeft, ChevronRight, ClipboardCopy, Plus } from 'lucide-react'
import { useState } from 'react'
import { useToday } from '../../app/useToday'
import { PageTop } from '../../components/PageTop'
import { BulkAction, BulkDelete, SelectBar, SelectToggle } from '../../components/SelectBar'
import { SelectBox } from '../../components/SelectBox'
import { useToast } from '../../components/toast-context'
import { deleteSessions, restoreSessions, saveTentirSettings, setPaid, setPaidMany } from '../../db/tentir'
import { isLate, monthRecap, sessionRange, unpaidByStudent, type CapacityState, type UnpaidStudent } from '../../domain/tentir'
import { fillTemplate, MESSAGE_TEMPLATES } from '../../domain/tentirPlus'
import { addDays, addMonths, DAY_SHORT, formatDateShort, formatMonth, monthOf, MONTH_NAMES, weekday, weekStart } from '../../domain/time'
import { formatNumber, formatRupiah } from '../../lib/format'
import { useSelection } from '../../lib/selection'
import type { TentirSession } from '../../types'
import { useTentirPage, type TentirPageData } from './data'
import { SessionEditor, type SessionDraft } from './SessionEditor'
import { MaterialsTab, SlotsTab, StudentsTab } from './TentirPlus'
import { activePackage, packageUsage } from '../../domain/tentirPlus'
import { RollingNumber } from '../../components/RollingNumber'

const shortDate = (d: string) => `${Number(d.slice(8))} ${MONTH_NAMES[Number(d.slice(5, 7)) - 1].slice(0, 3)}`
const hrs = (h: number) => `${formatNumber(h, 1)} j`

const CAP_TEXT: Record<CapacityState, (d: TentirPageData) => string> = {
  kosong: () => 'Belum ada sesi minggu ini.',
  kurang: (d) => `Kurang ${hrs(d.capacity.min - d.summary.hours)} dari kuota minimum.`,
  pas: () => 'Dalam kuota sampingan.',
  lewat: (d) => `Lewat kapasitas ${hrs(d.summary.hours - d.capacity.max)}: naikkan Rp/jam, bukan jamnya.`,
}

function Tiles({ data }: { data: TentirPageData }) {
  const { summary: s, capacity: cap, last28 } = data
  return (
    <section className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="card">
        <div className="text-xs text-muted">Jam tentir</div>
        <div className="mt-1 text-[22px] font-semibold tabular-nums">
          <RollingNumber value={s.hours} format={hrs} />
          <span className="text-[13px] font-normal text-faint">
            {' '}
            / {cap.min}–{cap.max} j
          </span>
        </div>
        <div className="relative my-2.5 h-1.5 rounded-full bg-track" aria-hidden="true">
          <div
            className="absolute inset-y-0 right-0 rounded-full"
            style={{ left: `${(cap.min / cap.max) * 100}%`, background: 'color-mix(in srgb, var(--color-tentir) 22%, transparent)' }}
          />
          <div
            className={`bar-anim absolute inset-y-0 left-0 rounded-full ${data.state === 'lewat' ? 'bg-danger' : 'bg-tentir'}`}
            style={{ width: `${Math.min(100, (s.hours / cap.max) * 100)}%` }}
          />
        </div>
        <p className={`text-xs ${data.state === 'lewat' ? 'text-danger' : 'text-muted'}`}>{CAP_TEXT[data.state](data)}</p>
      </div>
      <div className="card">
        <div className="text-xs text-muted">Pemasukan</div>
        <div className="mt-1 text-[22px] font-semibold tabular-nums">
          <RollingNumber value={s.fee} format={formatRupiah} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {s.count} sesi · lunas {formatRupiah(s.paid)}
          {s.fee > s.paid ? ` · belum ${formatRupiah(s.fee - s.paid)}` : ''}
        </p>
      </div>
      <div className="card">
        <div className="text-xs text-muted">Rp per jam</div>
        <div className="mt-1 text-[22px] font-semibold tabular-nums">
          {s.perHour ? <RollingNumber value={s.perHour} format={formatRupiah} /> : '–'}
        </div>
        <p className="mt-2 text-xs text-muted">
          {last28.perHour
            ? `Rata-rata 4 minggu ${formatRupiah(last28.perHour)} · ${hrs(last28.hours)}`
            : 'Angka yang dinaikkan, bukan jamnya.'}
        </p>
      </div>
    </section>
  )
}

const MONTH_TEXT: Record<CapacityState, string> = {
  kosong: 'Belum ada sesi bulan ini.',
  kurang: 'Di bawah kuota minimum bulan ini.',
  pas: 'Dalam kuota sampingan.',
  lewat: 'Lewat kapasitas bulan ini.',
}

/** Rekap bulanan: total jam dibanding kuota (9–15 j/minggu diskalakan ke jumlah hari bulan itu) + pemasukannya. */
function MonthCard({ data, today }: { data: TentirPageData; today: string }) {
  const [month, setMonth] = useState(() => monthOf(today))
  const r = monthRecap(data.allSessions, month, data.capacity, data.limit)
  const { quota } = r
  return (
    <div className="card">
      <h3 className="card-title">
        Rekap bulan
        <span className="ml-auto flex items-center gap-1">
          <button type="button" className="btn-ghost p-1.5" onClick={() => setMonth(addMonths(month, -1))} aria-label="Bulan sebelumnya">
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span className="min-w-[110px] text-center text-[13px] font-medium">{formatMonth(month)}</span>
          <button type="button" className="btn-ghost p-1.5" onClick={() => setMonth(addMonths(month, 1))} aria-label="Bulan berikutnya">
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </span>
      </h3>
      <div className="text-[22px] font-semibold tabular-nums">
        <RollingNumber value={r.hours} format={hrs} />
        <span className="text-[13px] font-normal text-faint">
          {' '}
          / {formatNumber(quota.min, 0)}–{formatNumber(quota.max, 0)} j
        </span>
      </div>
      <div className="relative my-2.5 h-1.5 rounded-full bg-track" aria-hidden="true">
        <div
          className="absolute inset-y-0 right-0 rounded-full"
          style={{ left: `${(quota.min / quota.max) * 100}%`, background: 'color-mix(in srgb, var(--color-tentir) 22%, transparent)' }}
        />
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${r.state === 'lewat' ? 'bg-danger' : 'bg-tentir'}`}
          style={{ width: `${Math.min(100, (r.hours / quota.max) * 100)}%` }}
        />
      </div>
      <p className={`text-xs ${r.state === 'lewat' ? 'text-danger' : 'text-muted'}`}>{MONTH_TEXT[r.state]}</p>
      <div className="mt-3 flex justify-between border-t border-line pt-3 text-[13px] text-muted">
        <span>Pemasukan · {r.count} sesi</span>
        <b className="font-semibold text-text tabular-nums">{formatRupiah(r.fee)}</b>
      </div>
      <p className="mt-1 text-xs text-muted">
        Lunas {formatRupiah(r.paid)}
        {r.fee > r.paid ? ` · belum ${formatRupiah(r.fee - r.paid)}` : ''}
        {r.perHour ? ` · ${formatRupiah(r.perHour)}/jam` : ''}
      </p>
    </div>
  )
}

function Days({ data, today, onAdd }: { data: TentirPageData; today: string; onAdd: (date: string) => void }) {
  const top = Math.max(3, ...data.perDay)
  return (
    <section className="card">
      <h2 className="card-title">Jam per hari</h2>
      <div className="grid grid-cols-7 gap-1.5">
        {data.dates.map((d, i) => {
          const h = data.perDay[i]
          const type = data.dayTypes.get(d)
          const late = data.sessions.some((s) => s.date === d && isLate(s, data.limit) === true)
          return (
            <button
              key={d}
              type="button"
              onClick={() => onAdd(d)}
              aria-label={`${DAY_SHORT[weekday(d)]} ${shortDate(d)}: ${hrs(h)}${late ? `, melewati ${data.limit}` : ''}. Tambah sesi.`}
              className={`flex flex-col items-center gap-1 rounded-xl py-2 transition hover:bg-surface-2 ${d === today ? 'bg-surface-2' : ''}`}
            >
              <span className="text-[11px] text-muted tabular-nums">{h ? formatNumber(h, 1) : ''}</span>
              <span className="flex h-16 w-5 items-end overflow-hidden rounded-md bg-track">
                <span className={`w-full rounded-md ${late ? 'bg-uang' : 'bg-tentir'}`} style={{ height: `${(h / top) * 100}%` }} />
              </span>
              <span className="text-[11px] font-medium">{DAY_SHORT[weekday(d)]}</span>
              <span className="text-[10px] text-faint">{type === 'jaga' ? 'jaga' : type === 'pasca' ? 'pasca' : Number(d.slice(8))}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-faint">
        Ketuk hari untuk menambah sesi.
        {data.limit
          ? ` Kuning = selesai melewati ${data.limit} (tanpa penalti; quest tentir hari itu saja yang tidak dapat XP). Batas bisa diubah atau dimatikan di Setelan.`
          : ''}
      </p>
    </section>
  )
}

function SessionRow({
  s,
  limit,
  onEdit,
  select,
}: {
  s: TentirSession
  limit: string | null
  onEdit: () => void
  select?: { checked: boolean; onToggle: () => void }
}) {
  const toast = useToast()
  const late = isLate(s, limit)
  return (
    <li className="flex items-start gap-2 border-t border-line py-2 first:border-t-0">
      <button
        type="button"
        onClick={select ? select.onToggle : onEdit}
        aria-pressed={select?.checked}
        className="flex flex-1 items-start gap-2.5 text-left"
      >
        {select && <SelectBox checked={select.checked} />}
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold">{s.student}</span>
        <span className="flex-1 text-[13.5px]">
          {s.topic || 'Tanpa topik'}
          <span className="block text-xs text-muted tabular-nums">
            {sessionRange(s) ?? 'jam mulai kosong'} · {hrs(s.hours)} · {s.packageId ? 'paket' : formatRupiah(s.fee)}
            {late && <span className="text-uang-ink"> · melewati {limit}</span>}
          </span>
        </span>
      </button>
      {!select && (
        <button
          type="button"
          aria-pressed={s.paid}
          onClick={() =>
            void setPaid(s, !s.paid).then(() =>
              toast({
                message: s.paid ? `Sesi ${s.student} ditandai belum lunas.` : `Sesi ${s.student} lunas · masuk pemasukan.`,
                duration: 6000,
                action: { label: 'Urungkan', onClick: () => void setPaid(s, s.paid) },
              }),
            )
          }
          aria-label={s.paid ? `Sesi ${s.student} lunas; ketuk untuk menandai belum` : `Tandai sesi ${s.student} lunas`}
          className={`chip py-1 text-xs ${s.paid ? 'border-transparent bg-ok text-on-fill' : ''}`}
        >
          {s.paid ? 'Lunas' : 'Belum'}
        </button>
      )}
    </li>
  )
}

function Sessions({ data, onEdit, onAdd }: { data: TentirPageData; onEdit: (s: TentirSession) => void; onAdd: () => void }) {
  const toast = useToast()
  const sel = useSelection(data.sessions)
  const removeSelected = async () => {
    const rows = await deleteSessions(sel.ids)
    sel.exit()
    toast({
      message: `${rows.length} sesi dihapus (transaksi lunasnya ikut dihapus).`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void restoreSessions(rows) },
    })
  }
  const settleSelected = async () => {
    const prev = await setPaidMany(
      data.sessions.filter((s) => sel.has(s.id)),
      true,
    )
    sel.exit()
    toast({
      message: `${prev.length} sesi ditandai lunas · masuk pemasukan.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void setPaidMany(prev, false) },
    })
  }
  const byDate = data.dates.map((d) => ({ d, list: data.sessions.filter((s) => s.date === d) })).filter((g) => g.list.length)
  return (
    <section className="card">
      <h2 className="card-title">
        Sesi <span className="text-[13px] font-medium text-faint">{data.sessions.length}</span>
        <span className="ml-auto flex items-center gap-2">
          <SelectToggle sel={sel} total={data.sessions.length} />
          <button type="button" onClick={onAdd} className="btn-primary -my-1 py-1.5">
            <Plus size={15} aria-hidden="true" /> Sesi
          </button>
        </span>
      </h2>
      {!byDate.length && <p className="text-[13px] text-muted">Belum ada sesi di minggu ini.</p>}
      {byDate.map((g) => (
        <div key={g.d} className="mb-2">
          <div className="text-xs font-medium tracking-wide text-faint uppercase">{formatDateShort(g.d)}</div>
          <ul>
            {g.list.map((s) => (
              <SessionRow
                key={s.id}
                s={s}
                limit={data.limit}
                onEdit={() => onEdit(s)}
                select={sel.active ? { checked: sel.has(s.id), onToggle: () => sel.toggle(s.id) } : undefined}
              />
            ))}
          </ul>
        </div>
      ))}
      <SelectBar sel={sel} total={data.sessions.length}>
        <BulkAction count={sel.count} onClick={() => void settleSelected()}>
          Tandai lunas
        </BulkAction>
        <BulkDelete count={sel.count} onConfirm={() => void removeSelected()} />
      </SelectBar>
    </section>
  )
}

function Unpaid({ data, today, onEdit }: { data: TentirPageData; today: string; onEdit: (s: TentirSession) => void }) {
  const rows = unpaidByStudent(data.unpaid, today)
  if (!rows.length) return null
  const total = rows.reduce((a, r) => a + r.fee, 0)
  const hours = Math.round(rows.reduce((a, r) => a + r.hours, 0) * 10) / 10
  return (
    <section className="card">
      <h2 className="card-title flex-wrap">
        Belum dibayar
        <span className="ml-auto text-[13px] font-medium text-uang-ink tabular-nums">
          {hrs(hours)} · {formatRupiah(total)}
        </span>
      </h2>
      <ul>
        {rows.map((r) => (
          <UnpaidStudentRow
            key={r.student}
            row={r}
            sessions={data.unpaid.filter((s) => s.student === r.student)}
            data={data}
            onEdit={onEdit}
          />
        ))}
      </ul>
    </section>
  )
}

function UnpaidStudentRow({
  row,
  sessions,
  data,
  onEdit,
}: {
  row: UnpaidStudent
  sessions: TentirSession[]
  data: TentirPageData
  onEdit: (s: TentirSession) => void
}) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const settle = async () => {
    const prev = await setPaidMany(sessions, true)
    toast({
      message: `${row.student}: ${prev.length} sesi dilunasi · masuk pemasukan.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void setPaidMany(prev, false) },
    })
  }
  const copyBill = async () => {
    const text = fillTemplate(MESSAGE_TEMPLATES.find((t) => t.key === 'tagihan')!.text, {
      inisial: row.student,
      jumlah: String(row.count),
      totaljam: formatNumber(row.hours, 1),
      total: formatRupiah(row.fee),
    })
    try {
      await navigator.clipboard.writeText(text)
      toast({ message: 'Tagihan disalin.' })
    } catch {
      toast({ message: 'Tidak bisa menyalin otomatis.', tone: 'error' })
    }
  }
  return (
    <li className="border-t border-line py-2 first:border-t-0">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2.5 text-left">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold">{row.student}</span>
        <span className="flex-1 text-[13.5px]">
          {hrs(row.hours)} belum dibayar
          <span className="block text-xs text-muted tabular-nums">
            {row.count} sesi · sejak {formatDateShort(row.since)}
          </span>
        </span>
        <span className="text-[13.5px] text-uang-ink tabular-nums">{formatRupiah(row.fee)}</span>
        <ChevronDown size={15} aria-hidden="true" className={`text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-1 ml-[42px]">
          <ul>
            {sessions.map((s) => (
              <SessionRow key={s.id} s={s} limit={data.limit} onEdit={() => onEdit(s)} />
            ))}
          </ul>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <BulkDelete count={sessions.length} label="Lunas semua" verb="lunaskan" threshold={1} onConfirm={() => void settle()} />
            <button type="button" className="btn-ghost border border-line px-2.5 py-1.5 text-[13px]" onClick={() => void copyBill()}>
              <ClipboardCopy size={14} aria-hidden="true" /> Salin tagihan
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

function Settings({ data }: { data: TentirPageData }) {
  const toast = useToast()
  const save = (change: Parameters<typeof saveTentirSettings>[0]) =>
    void saveTentirSettings(change).catch((e: Error) => toast({ message: e.message, tone: 'error' }))
  const num = (v: string) => Number(v.replace(/[^\d,.]/g, '').replace(',', '.'))
  return (
    <section className="card">
      <h2 className="card-title">Setelan tentir</h2>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-muted">
          Tarif / jam
          <input
            className="field mt-1"
            inputMode="numeric"
            defaultValue={data.rate.toLocaleString('id-ID')}
            onBlur={(e) => {
              const v = Number(e.target.value.replace(/[^\d]/g, ''))
              if (v >= 10_000) save({ rate: v })
            }}
          />
        </label>
        <label className="text-xs text-muted">
          Kuota min (j)
          <input
            className="field mt-1"
            inputMode="decimal"
            defaultValue={data.capacity.min}
            onBlur={(e) => {
              const v = num(e.target.value)
              if (v >= 0 && v <= 60) save({ min: v })
            }}
          />
        </label>
        <label className="text-xs text-muted">
          Kuota maks (j)
          <input
            className="field mt-1"
            inputMode="decimal"
            defaultValue={data.capacity.max}
            onBlur={(e) => {
              const v = num(e.target.value)
              if (v > 0 && v <= 60) save({ max: v })
            }}
          />
        </label>
      </div>
      <p className="mt-2 text-xs text-faint">
        Tarif 1:1 bawaan Rp85.000/jam. Kuota sampingan 9–15 j/minggu dipakai juga di Beranda dan Muhasabah. Catat cepat: “AB 2j anatomi
        19.00 lunas”.
      </p>
    </section>
  )
}

export function TentirPage() {
  const today = useToday()
  const [monday, setMonday] = useState(() => weekStart(today))
  const data = useTentirPage(monday, today)
  const [editing, setEditing] = useState<SessionDraft | null>(null)
  const thisWeek = monday === weekStart(today)
  const newOn = (date: string) => setEditing({ date })
  const [tab, setTab] = useState<'sesi' | 'murid' | 'slot' | 'materi'>('sesi')
  return (
    <>
      <PageTop title="Tentir" />
      <h1 className="mt-4 text-[26px] font-semibold tracking-tight md:hidden">Tentir</h1>
      <div
        role="tablist"
        aria-label="Bagian Tentir"
        className="mt-3 flex gap-1 overflow-x-auto rounded-full bg-surface-2 p-[3px] md:mt-[26px] md:w-fit"
      >
        {(
          [
            ['sesi', 'Sesi'],
            ['murid', 'Murid & paket'],
            ['slot', 'Slot & pesan'],
            ['materi', 'Materi'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] ${tab === v ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {data && tab === 'murid' && <StudentsTab data={data} today={today} />}
      {data && tab === 'slot' && <SlotsTab data={data} today={today} />}
      {data && tab === 'materi' && <MaterialsTab data={data} />}
      {tab === 'sesi' && (
        <>
          <section className="mt-3 flex items-center gap-1">
            <button type="button" className="btn-ghost p-2" onClick={() => setMonday(addDays(monday, -7))} aria-label="Minggu sebelumnya">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <div className="min-w-[150px] text-center">
              <div className="font-serif text-xl">
                {thisWeek ? 'Minggu ini' : `${shortDate(monday)} – ${shortDate(addDays(monday, 6))}`}
              </div>
              <div className="text-xs text-muted">
                {shortDate(monday)} – {shortDate(addDays(monday, 6))}
              </div>
            </div>
            <button type="button" className="btn-ghost p-2" onClick={() => setMonday(addDays(monday, 7))} aria-label="Minggu berikutnya">
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </section>
          {data && (
            <>
              <Tiles data={data} />
              <div className="mt-3">
                <MonthCard data={data} today={today} />
              </div>
              <div className="stagger mt-3 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
                <Days data={data} today={today} onAdd={newOn} />
                <Sessions data={data} onEdit={setEditing} onAdd={() => newOn(thisWeek ? today : monday)} />
                <Unpaid data={data} today={today} onEdit={setEditing} />
                <Settings data={data} />
              </div>
            </>
          )}
        </>
      )}
      {data && (
        <SessionEditor
          draft={editing}
          rate={data.rate}
          limit={data.limit}
          students={data.students}
          studentRates={new Map(data.studentRows.filter((x) => x.rate).map((x) => [x.initials, x.rate!]))}
          packageFor={(initials) => {
            const p = activePackage(initials, data.packages, data.allSessions)
            return p ? { id: p.id, name: p.name, left: packageUsage(p, data.allSessions).left } : null
          }}
          topics={data.materials.map((m) => m.title)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}
