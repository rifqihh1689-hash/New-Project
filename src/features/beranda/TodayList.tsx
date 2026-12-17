import { CircleDashed, CircleCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Check } from '../../components/Check'
import { SwipeRow } from '../../components/SwipeRow'
import { RoleTag } from '../../components/RoleTag'
import { useToast } from '../../components/toast-context'
import { moveTasks, setHabitDone, setWorkEnd, toggleTask, type DailyRow } from '../../db/daily'
import { roleLookup } from '../../db/structure'
import { addDays, formatDateShort } from '../../domain/time'
import { isItemDone, itemsForDay, itemXp } from '../../domain/xp'
import type { Role, WorkEnd } from '../../types'
import { SleepSheet } from './SleepSheet'
import type { BerandaData } from './data'

/** Tugas + rutin hari ini. Pasca-jaga: hanya pemulihan. */
export function TodayList({ data }: { data: BerandaData }) {
  const toast = useToast()
  const { snap, rules } = data
  const role = roleLookup(data.roles)
  const effType = snap.result.effType
  const all = itemsForDay(snap.rows, effType)
  // Quest mingguan dihitung terpisah: tidak masuk syarat lolos, tidak muncul di pasca-jaga.
  const rows = all.filter((r) => !r.weekly)
  const weekly = effType === 'pasca' ? [] : all.filter((r) => r.weekly)
  const tasks = rows.filter((r) => r.kind === 'task')
  const habits = rows.filter((r) => r.kind === 'habit')
  const input = { sleepNight: snap.day?.sleepNight ?? null, nap: snap.day?.nap ?? 0, workEnd: snap.day?.workEnd ?? null }
  const doneOf = (r: DailyRow) => isItemDone({ ...r, kind: r.habitKind }, input, rules)

  const [sleepOpen, setSleepOpen] = useState(false)
  const toggle = async (r: DailyRow) => {
    if (r.task) await toggleTask(r.task)
    else await setHabitDone(r.id, data.today, !r.done)
  }

  const moveTomorrow = async (r: DailyRow) => {
    if (!r.task) return
    const tomorrow = addDays(data.today, 1)
    await moveTasks([r.id], tomorrow)
    toast({ message: `"${r.title}" dipindah ke besok.`, action: { label: 'Urungkan', onClick: () => void moveTasks([r.id], data.today) } })
  }

  const row = (r: DailyRow) => {
    const other = !!(r.weekly && r.doneOn)
    const done = doneOf(r) || other
    const xp = data.snap.day?.type && !other ? itemXp(r.size, effType, rows.length, rules) : 0
    const auto = !!r.habitKind && r.habitKind !== 'normal'
    // Habit otomatis bukan kotak centang: tampil sebagai status + tombol ke tempat mengisinya.
    if (auto)
      return (
        <AutoRow
          key={r.id}
          row={r}
          done={done}
          xp={xp}
          role={role(r.roleId)}
          workEnd={snap.day?.workEnd ?? null}
          limit={rules.workEndLimit}
          sleepRecorded={snap.day?.sleepNight != null}
          onSleep={() => setSleepOpen(true)}
          onWorkEnd={(v) => void setWorkEnd(data.today, snap.day?.workEnd === v ? null : v)}
        />
      )
    return (
      <TodayRow
        key={r.id}
        row={r}
        done={done}
        other={other}
        xp={xp}
        role={role(r.roleId)}
        onToggle={() => void toggle(r)}
        onRight={auto || other ? undefined : () => void toggle(r)}
        onLeft={r.task && !done ? () => void moveTomorrow(r) : undefined}
      />
    )
  }

  return (
    <div className="card">
      <h3 className="card-title">
        Tugas hari ini <span className="text-[13px] font-medium text-faint">{rows.length}</span>
        <a href="#/tugas" className="ml-auto text-[13px] font-normal text-faint hover:text-text">
          Buka papan →
        </a>
      </h3>
      {data.agenda.length > 0 && (
        <ul className="mb-2 grid gap-1 rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
          {data.agenda.map((ev) => (
            <li key={ev.id} className="flex gap-2">
              <span className="w-[86px] shrink-0 text-muted tabular-nums">
                {ev.start ? `${ev.start}${ev.end ? `–${ev.end}` : ''}` : 'hari ini'}
              </span>
              <span className="flex-1">{ev.title}</span>
            </li>
          ))}
        </ul>
      )}
      {tasks.length === 0 && (
        <p className="pb-2 text-[13px] text-muted">
          {effType === 'pasca' ? 'Tidak ada tugas pemulihan tambahan.' : 'Belum ada tugas. Catat cepat dari kolom di atas atau tombol +.'}
        </p>
      )}
      <ul>{tasks.map(row)}</ul>
      {habits.length > 0 && (
        <>
          <div className="mt-3 mb-1 flex items-center text-xs font-medium tracking-wide text-faint uppercase">
            Rutin
            <a href="#/habit" className="ml-auto font-normal tracking-normal normal-case hover:text-text">
              Atur habit →
            </a>
          </div>
          <ul>{habits.map(row)}</ul>
        </>
      )}
      {weekly.length > 0 && (
        <>
          <div className="mt-3 mb-1 flex items-center text-xs font-medium tracking-wide text-faint uppercase">
            Mingguan · 1× per minggu
            <span className="ml-auto font-normal tracking-normal normal-case">tidak masuk syarat lolos</span>
          </div>
          <ul>{weekly.map(row)}</ul>
        </>
      )}
      {!snap.day?.type && <p className="mt-2 text-xs text-faint">Rutin muncul setelah tipe hari dipilih.</p>}
      {effType === 'pasca' && (
        <p className="mt-2.5 text-xs text-faint">Pasca-jaga hanya berisi tugas pemulihan. Tugas lain sudah dipindah ke besok.</p>
      )}
      <SleepSheet open={sleepOpen} onClose={() => setSleepOpen(false)} date={data.today} day={snap.day} rules={rules} />
    </div>
  )
}

/** Satu baris Hari ini: geser kanan = selesai/batal, geser kiri = besok; "+XP" melayang saat selesai. */
function TodayRow({
  row: r,
  done,
  other,
  xp,
  role,
  onToggle,
  onRight,
  onLeft,
}: {
  row: DailyRow
  done: boolean
  other: boolean
  xp: number
  role: Role
  onToggle: () => void
  onRight?: () => void
  onLeft?: () => void
}) {
  const [burst, setBurst] = useState(0)
  const prev = useRef(done)
  useEffect(() => {
    if (done && !prev.current && xp > 0) setBurst((n) => n + 1)
    prev.current = done
  }, [done, xp])
  return (
    <SwipeRow onRight={onRight} onLeft={onLeft} rightLabel={done ? 'Batal' : 'Selesai'} className="border-t border-line first:border-t-0">
      <div className="flex items-start gap-3 px-1">
        <Check checked={done} disabled={other} onChange={onToggle} label={`Centang ${r.title}`}>
          <span className={`min-w-0 flex-1 transition-colors duration-300 ${done ? 'text-faint line-through' : ''}`}>
            {r.title}
            {other && <span className="ml-1.5 text-[11px] text-faint no-underline">selesai {formatDateShort(r.doneOn!)}</span>}
            {r.important && !done && (
              <span
                className="ml-1.5 rounded-md px-[7px] py-0.5 text-[11px] text-danger"
                style={{ background: 'color-mix(in srgb, var(--danger) 14%, transparent)' }}
              >
                Penting
              </span>
            )}
          </span>
        </Check>
        <span className="relative flex items-center gap-2 pt-[11px]">
          <RoleTag role={role} compact />
          {xp > 0 && <span className="text-[11.5px] text-faint tabular-nums">+{xp}</span>}
          {burst > 0 && (
            <span
              key={burst}
              aria-hidden="true"
              className="animate-xp-float pointer-events-none absolute -top-3 right-0 text-xs font-bold text-ok"
            >
              +{xp} XP
            </span>
          )}
        </span>
      </div>
    </SwipeRow>
  )
}

/**
 * Habit yang terisi dari data lain (tidur, berhenti kerja, sesi tentir). Tidak memakai kotak centang supaya tidak
 * tampak bisa dicentang; yang bisa diisi langsung punya tombolnya sendiri di baris ini.
 */
function AutoRow({
  row: r,
  done,
  xp,
  role,
  workEnd,
  limit,
  sleepRecorded,
  onSleep,
  onWorkEnd,
}: {
  row: DailyRow
  done: boolean
  xp: number
  role: Role
  workEnd: WorkEnd | null
  limit: string | null
  sleepRecorded: boolean
  onSleep: () => void
  onWorkEnd: (v: WorkEnd) => void
}) {
  const Icon = done ? CircleCheck : CircleDashed
  const source = r.habitKind === 'sleep' ? 'dari jam tidur' : r.habitKind === 'workend' ? 'jam berhenti kerja' : 'dari sesi tentir hari ini'
  const opt = (v: WorkEnd, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={workEnd === v}
      onClick={() => onWorkEnd(v)}
      className={`min-h-9 rounded-full border px-3 text-[12.5px] transition active:scale-95 ${
        workEnd === v ? 'border-transparent bg-btn text-btn-text' : 'border-line text-muted hover:bg-surface-2'
      }`}
    >
      {label}
    </button>
  )
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-line px-1 py-2.5 first:border-t-0">
      <Icon size={20} strokeWidth={1.75} className={`mt-px shrink-0 ${done ? 'text-ok' : 'text-faint'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={done ? 'text-muted' : ''}>{r.title}</span>
        <span className="block text-[11.5px] text-faint">
          {done ? 'tercapai' : 'belum tercapai'} · {source}
        </span>
      </span>
      <span className="flex items-center gap-2 pt-0.5">
        <RoleTag role={role} compact />
        {xp > 0 && <span className="text-[11.5px] text-faint tabular-nums">+{xp}</span>}
      </span>
      {r.habitKind === 'sleep' && (
        <span className="basis-full pl-8">
          <button type="button" onClick={onSleep} className="btn-ghost min-h-9 border border-line px-3 text-[12.5px]">
            {sleepRecorded ? 'Ubah jam tidur' : 'Isi jam tidur'}
          </button>
        </span>
      )}
      {r.habitKind === 'workend' && limit && (
        <span role="radiogroup" aria-label={`Berhenti kerja ≤ ${limit}`} className="flex basis-full gap-1.5 pl-8">
          {opt('ok', `Sudah, ≤ ${limit}`)}
          {opt('late', 'Lewat')}
        </span>
      )}
    </li>
  )
}
