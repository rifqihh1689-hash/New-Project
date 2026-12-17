import { useLiveQuery } from 'dexie-react-hooks'
import { Check, CircleCheck, MoonStar } from 'lucide-react'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { useToast } from '../../components/toast-context'
import { db } from '../../db/db'
import {
  addTask,
  loadDaySnapshot,
  moveTasks,
  moveUndoneToTomorrow,
  setCheckedIn,
  setEnergy,
  setHabitDone,
  setMood,
  setMutabaahDone,
  setSleep,
  setWorkEnd,
} from '../../db/daily'
import { ritmeNightSleep } from '../../domain/checkin'
import { dayTypeLabel, suggestDayType } from '../../domain/dayType'
import { ENERGY_LABELS, ENERGY_LEVELS } from '../../domain/energy'
import { carryType } from '../../domain/jaga'
import { addDays, DAY_NAMES, MONTH_NAMES, weekday } from '../../domain/time'
import { privateId } from '../../lib/id'
import type { Day, DayType, ISODate } from '../../types'
import type { BerandaData } from './data'
import { DayTypePicker } from './DayTypePicker'

const MOODS = [
  { value: 1, emoji: '😞', label: 'Berat' },
  { value: 2, emoji: '😐', label: 'Biasa' },
  { value: 3, emoji: '🙂', label: 'Baik' },
] as const

const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition active:scale-95 ${
    on ? 'border-transparent bg-text text-surface' : 'border-line text-muted hover:bg-surface-2'
  }`

const hours = (h: number) => `${h.toLocaleString('id-ID')} j`
const shortDate = (d: ISODate) => `${DAY_NAMES[weekday(d)]} ${Number(d.slice(8))} ${MONTH_NAMES[Number(d.slice(5, 7)) - 1].slice(0, 3)}`

/**
 * Check-in malam: satu ritual untuk menutup hari (tidur, habit, mutaba'ah, berhenti kerja, sisa tugas, besok,
 * energi & suasana hati), ditutup ringkasan XP / lolos / streak. Muncul mulai sore; setelah selesai jadi satu baris.
 */
export function CheckInCard({ data }: { data: BerandaData }) {
  const [open, setOpen] = useState(() => new URLSearchParams(location.hash.split('?')[1] ?? '').has('checkin'))
  const done = !!data.snap.day?.checkedInAt
  const r = data.snap.result
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`card flex w-full items-center gap-3 text-left transition hover:border-faint ${done ? '' : 'border-ok'}`}
      >
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${done ? 'bg-surface-2 text-ok' : 'bg-ok text-on-fill'}`}>
          {done ? <Check size={18} aria-hidden="true" /> : <MoonStar size={17} aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{done ? 'Hari ini sudah dicatat' : 'Check-in malam'}</span>
          <span className="block text-[12.5px] text-muted">
            {done
              ? `${r.xp} XP · ${r.total ? (r.pass ? 'lolos' : 'belum lolos') : 'tanpa isi'} · ketuk untuk mengubah`
              : 'Tutup hari dalam satu layar: tidur, habit, mutaba’ah, besok. ±1 menit.'}
          </span>
        </span>
      </button>
      <CheckInSheet data={data} date={data.today} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

const missedKey = (date: ISODate) => `qawwam:checkin-lewati:${date}`

/**
 * Kemarin belum dicatat (dan masih dalam jendela isi mundur): satu ajakan lembut untuk mengisinya, bukan teguran.
 * Bisa dilewati; tidak muncul untuk hari jaga (tidak ada malam untuk check-in).
 */
export function MissedCheckIn({ data }: { data: BerandaData }) {
  const date = addDays(data.today, -1)
  const [open, setOpen] = useState(false)
  const [skipped, setSkipped] = useState(() => localStorage.getItem(missedKey(date)) === '1')
  const y = data.yesterday
  const started = !!data.firstDate && data.firstDate <= date
  // Selama lembarnya terbuka tetap dipasang, supaya layar penutup tampil walau kemarin baru saja tercatat.
  if (!open && (!started || skipped || y?.checkedInAt || y?.frozen || y?.type === 'jaga')) return null
  const skip = () => {
    localStorage.setItem(missedKey(date), '1')
    setSkipped(true)
  }
  return (
    <section className="card" aria-labelledby="missed-checkin">
      <h3 id="missed-checkin" className="text-[15px] font-semibold">
        Kemarin belum dicatat
      </h3>
      <p className="mt-1 text-[13px] leading-snug text-muted">
        {shortDate(date)} masih bisa diisi, XP dan streak-nya ikut terhitung. Cukup ±30 detik.
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary flex-1 py-2.5" onClick={() => setOpen(true)}>
          Isi kemarin
        </button>
        <button type="button" className="btn-ghost border border-line px-4" onClick={skip}>
          Lewati
        </button>
      </div>
      <CheckInSheet data={data} date={date} open={open} onClose={() => setOpen(false)} />
    </section>
  )
}

function CheckInSheet({ data, date, open, onClose }: { data: BerandaData; date: ISODate; open: boolean; onClose: () => void }) {
  const title = date === data.today ? 'Check-in malam' : `Check-in ${shortDate(date)}`
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      {open && <CheckInFlow data={data} date={date} onClose={onClose} />}
    </Sheet>
  )
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {aside && <span className="text-xs text-faint">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

function CheckInFlow({ data, date, onClose }: { data: BerandaData; date: ISODate; onClose: () => void }) {
  const [finished, setFinished] = useState(false)
  const snap = useLiveQuery(() => loadDaySnapshot(date, data.today), [date, data.today])
  const mutLogs = useLiveQuery(() => db.mutabaahLogs.where('date').equals(date).toArray(), [date])
  const next = addDays(date, 1)
  const nextDay = useLiveQuery(async () => (await db.days.get(privateId.day(next))) ?? null, [next])
  if (!snap || !mutLogs || nextDay === undefined) return <p className="py-6 text-center text-[13px] text-muted">Memuat…</p>
  return finished ? (
    <Summary data={data} date={date} snap={snap} nextType={nextDay?.type ?? null} onClose={onClose} />
  ) : (
    <CheckInForm data={data} date={date} snap={snap} mutLogs={mutLogs} nextDay={nextDay} onFinish={() => setFinished(true)} />
  )
}

type Snap = Awaited<ReturnType<typeof loadDaySnapshot>>

function CheckInForm({
  data,
  date,
  snap,
  mutLogs,
  nextDay,
  onFinish,
}: {
  data: BerandaData
  date: ISODate
  snap: Snap
  mutLogs: { itemId: string; done: boolean }[]
  nextDay: Pick<Day, 'type' | 'jagaShift'> | null
  onFinish: () => void
}) {
  const toast = useToast()
  const { rules } = data
  const day = snap.day
  const next = addDays(date, 1)
  const isToday = date === data.today
  const nextLabel = isToday ? 'besok' : 'hari ini'

  // Tidur: perkiraan dari ritme hanya disimpan bila diubah atau dikonfirmasi, tidak pernah diam-diam.
  const recorded = day?.sleepNight ?? null
  const estimate = ritmeNightSleep(data.ritme) ?? 5.5
  const [night, setNight] = useState<number | null>(null)
  const [nap, setNap] = useState<number | null>(null)
  const shownNight = night ?? recorded ?? estimate
  const shownNap = nap ?? day?.nap ?? 0
  const sleepStatus = night != null ? 'diubah' : recorded != null ? 'sudah tercatat' : 'belum diisi'
  const step = (d: number) => setNight(Math.min(12, Math.max(0, Math.round((shownNight + d) * 4) / 4)))

  const [priority, setPriority] = useState('')
  const [note, setNote] = useState(day?.moodNote ?? '')
  const habits = snap.rows.filter((r) => r.kind === 'habit' && (r.habitKind ?? 'normal') === 'normal' && !r.weekly)
  const mutDone = new Set(mutLogs.filter((l) => l.done).map((l) => l.itemId))
  const leftTasks = snap.rows.filter((r) => r.kind === 'task' && !r.done).length
  const suggested = suggestDayType(next, day ? carryType(day) : null) as DayType

  const moveLeft = async () => {
    const ids = await moveUndoneToTomorrow(date)
    toast({
      message: `${ids.length} tugas dipindah ke ${nextLabel}.`,
      action: { label: 'Urungkan', onClick: () => void moveTasks(ids, date) },
    })
  }
  const energy = async (v: (typeof ENERGY_LEVELS)[number]) => {
    await setEnergy(date, day?.energy === v ? null : v)
  }

  const finish = async () => {
    try {
      if (night != null || nap != null) await setSleep(date, night ?? recorded, shownNap)
      if (priority.trim()) await addTask({ title: priority.trim(), date: next, important: true })
      await setMood(date, day?.mood ?? null, note)
      await setCheckedIn(date)
      onFinish()
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }

  return (
    <div className="grid gap-5">
      <Section title="Tidur semalam" aside={sleepStatus}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="grid size-11 place-items-center rounded-full bg-surface-2 text-lg"
            onClick={() => step(-0.25)}
            aria-label="Kurangi 15 menit"
          >
            −
          </button>
          <span
            className={`min-w-[84px] text-center text-[20px] font-semibold tabular-nums ${night == null && recorded == null ? 'text-faint' : ''}`}
            aria-live="polite"
          >
            {hours(shownNight)}
          </span>
          <button
            type="button"
            className="grid size-11 place-items-center rounded-full bg-surface-2 text-lg"
            onClick={() => step(0.25)}
            aria-label="Tambah 15 menit"
          >
            +
          </button>
          {night == null && recorded == null && (
            <button type="button" className={chip(false)} onClick={() => setNight(estimate)}>
              Pakai perkiraan
            </button>
          )}
        </div>
        {night == null && recorded == null && (
          <p className="mt-1.5 text-xs text-faint">
            Angka abu-abu = perkiraan dari ritme. Tidak disimpan sampai kamu mengubah atau memakainya.
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Qailulah">
          <span className="mr-1 text-[13px] text-muted">Qailulah</span>
          {[0, 0.5, 1, 1.5].map((h) => (
            <button
              key={h}
              type="button"
              role="radio"
              aria-checked={shownNap === h}
              className={chip(shownNap === h)}
              onClick={() => setNap(h)}
            >
              {h === 0 ? 'tidak' : hours(h)}
            </button>
          ))}
        </div>
      </Section>

      {habits.length > 0 && (
        <Section title="Habit">
          <div className="flex flex-wrap gap-1.5">
            {habits.map((h) => (
              <button
                key={h.id}
                type="button"
                aria-pressed={h.done}
                className={chip(h.done)}
                onClick={() => void setHabitDone(h.id, date, !h.done)}
              >
                {h.done && <Check size={13} aria-hidden="true" />}
                {h.title}
              </button>
            ))}
          </div>
        </Section>
      )}

      {data.mutabaah.length > 0 && (
        <Section title="Mutaba'ah" aside="tanpa skor">
          <div className="flex flex-wrap gap-1.5">
            {data.mutabaah.map(({ item }) => {
              const done = mutDone.has(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={done}
                  className={chip(done)}
                  onClick={() => void setMutabaahDone(item.id, date, !done)}
                >
                  {done && <Check size={13} aria-hidden="true" />}
                  {item.name}
                </button>
              )
            })}
          </div>
        </Section>
      )}

      {(rules.workEndLimit || leftTasks > 0) && (
        <Section title="Tutup hari">
          {rules.workEndLimit && (
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-muted">Berhenti kerja</span>
              <div role="radiogroup" aria-label="Jam berhenti kerja" className="flex flex-1 rounded-full bg-surface-2 p-[3px]">
                {(
                  [
                    ['ok', `≤ ${rules.workEndLimit}`],
                    ['late', 'Lewat'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={day?.workEnd === v}
                    onClick={() => void setWorkEnd(date, day?.workEnd === v ? null : v)}
                    className={`min-h-9 flex-1 rounded-full px-3 text-[13px] ${day?.workEnd === v ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {leftTasks > 0 && (
            <button
              type="button"
              onClick={() => void moveLeft()}
              className="btn-ghost mt-2 min-h-11 w-full justify-between border border-line"
            >
              Pindahkan sisa tugas ke {nextLabel} <span className="text-faint tabular-nums">{leftTasks}</span>
            </button>
          )}
        </Section>
      )}

      <Section title={isToday ? 'Besok' : 'Hari ini'}>
        <DayTypePicker
          date={next}
          value={nextDay?.type ?? null}
          suggested={suggested}
          phase={data.phase}
          variant="segmented"
          jagaShift={nextDay?.jagaShift ?? null}
        />
        <input
          className="field mt-2"
          value={priority}
          maxLength={120}
          onChange={(e) => setPriority(e.target.value)}
          placeholder={`Satu prioritas utama ${nextLabel} (opsional)`}
          aria-label={`Prioritas ${nextLabel}`}
        />
      </Section>

      <Section title={isToday ? 'Hari ini bagaimana?' : 'Kemarin bagaimana?'}>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Suasana hati">
          {MOODS.map((m) => {
            const on = day?.mood === m.value
            return (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => void setMood(date, on ? null : m.value)}
                className={`flex flex-col items-center gap-0.5 rounded-2xl border py-2.5 transition active:scale-95 ${on ? 'border-text bg-surface-2' : 'border-line'}`}
              >
                <span className="text-[24px] leading-none" aria-hidden="true">
                  {m.emoji}
                </span>
                <span className="text-xs text-muted">{m.label}</span>
              </button>
            )
          })}
        </div>
        <div role="radiogroup" aria-label="Energi" className="mt-2 grid grid-cols-5 gap-1.5">
          {ENERGY_LEVELS.map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={day?.energy === v}
              onClick={() => void energy(v)}
              className={`min-h-11 rounded-xl border py-1.5 text-[12px] ${day?.energy === v ? 'border-transparent bg-btn text-btn-text' : 'border-line text-muted hover:bg-surface-2'}`}
            >
              <span className="block text-[14px] font-semibold tabular-nums">{v}</span>
              {ENERGY_LABELS[v - 1]}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-faint">Atas: suasana hati. Bawah: energi (1 habis, 5 prima).</p>
        <input
          className="field mt-2"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Catatan singkat (opsional)"
          aria-label="Catatan hari ini"
        />
      </Section>

      <button type="button" className="btn-primary w-full py-3" onClick={() => void finish()}>
        Selesai
      </button>
    </div>
  )
}

/** Layar penutup: apa yang didapat hari ini, supaya selesai mengisi terasa selesai. */
function Summary({
  data,
  date,
  snap,
  nextType,
  onClose,
}: {
  data: BerandaData
  date: ISODate
  snap: Snap
  nextType: DayType | null
  onClose: () => void
}) {
  const r = snap.result
  const isToday = date === data.today
  const safe = r.effType === 'jaga' || r.effType === 'pasca'
  const status = !snap.day?.type
    ? 'Tipe hari belum dipilih'
    : !r.total
      ? 'Tidak ada isi hari'
      : r.pass
        ? `Lolos · ${r.doneCount} dari ${r.total}`
        : `Belum lolos · ${r.doneCount} dari ${r.total}`
  const streakLine = safe
    ? `Streak ${data.streak.current} hari, aman di hari ${r.effType === 'pasca' ? 'pasca-jaga' : 'jaga'}.`
    : r.pass || !r.total
      ? `Streak ${data.streak.current} hari terjaga.`
      : `Kurang ${Math.max(1, Math.ceil((r.total * data.rules.passPct) / 100 - 1e-9) - r.doneCount)} centang lagi untuk lolos. Masih bisa dicentang ${isToday ? 'besok' : 'hari ini'}.`
  const rows: [string, string][] = [
    ['XP', `${r.xp}${r.penalty ? ` (−${r.penalty} lewat batas)` : ''}`],
    ['Hari', status],
    [isToday ? 'Besok' : 'Hari ini', nextType ? dayTypeLabel(nextType, data.phase) : 'belum dipilih'],
  ]
  return (
    <div className="grid gap-5 text-center">
      <div className="grid justify-items-center gap-2 pt-2">
        <span className="animate-pop-in grid size-14 place-items-center rounded-full bg-ok text-on-fill">
          <CircleCheck size={28} aria-hidden="true" />
        </span>
        <h3 className="text-[18px] font-semibold">{isToday ? 'Hari ini tercatat' : 'Kemarin tercatat'}</h3>
        <p className="max-w-[320px] text-[13.5px] text-muted">{streakLine}</p>
      </div>
      <dl className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line text-left text-[14px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 bg-surface px-4 py-2.5">
            <dt className="text-muted">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="btn-primary w-full py-3" onClick={onClose}>
        {isToday ? 'Selamat istirahat' : 'Tutup'}
      </button>
    </div>
  )
}
