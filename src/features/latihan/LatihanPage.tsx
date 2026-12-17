import { ChevronDown, Dumbbell, Footprints, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useToday } from '../../app/useToday'
import { PageTop } from '../../components/PageTop'
import { Fold } from '../../components/Fold'
import { BulkDelete, SelectBar, SelectToggle } from '../../components/SelectBar'
import { SelectBox } from '../../components/SelectBox'
import { useToast } from '../../components/toast-context'
import {
  applyProgram,
  deleteWorkout,
  deleteWorkouts,
  newExercise,
  restoreWorkout,
  restoreWorkouts,
  saveSplit,
  saveTargets,
  undoProgram,
} from '../../db/training'
import { inDay, inProgram, MUSCLE_LABELS, muscleOf, SPLITS } from '../../domain/exerciseCatalog'
import { formatDuration, formatPace, isWork, parseDuration, riegel, type Readiness, type StrengthAction } from '../../domain/training'
import { addDays, formatDateShort, MONTH_NAMES } from '../../domain/time'
import { formatNumber } from '../../lib/format'
import { useSelection } from '../../lib/selection'
import type { Exercise, RunType, TrainingSplit, Workout } from '../../types'
import { CatalogSheet } from './Catalog'
import { useLatihan, type LatihanData } from './data'
import { LineChart, type ChartPoint } from './LineChart'
import { ExerciseEditor } from './ExerciseEditor'
import { RunForm, StrengthForm } from './forms'
import { Sparkline } from './Sparkline'
import { WeekPlan } from './WeekPlan'

const READY: Record<Readiness, { label: string; tone: string }> = {
  normal: { label: 'Siap latihan normal', tone: 'text-ok' },
  'ringan-tidur': { label: 'Tidur < 5 jam: latihan ringan', tone: 'text-uang' },
  'ringan-pasca': { label: 'Pasca-jaga: teknik saja', tone: 'text-uang' },
  jaga: { label: 'Hari jaga: istirahat latihan', tone: 'text-muted' },
}

const ACTION: Record<StrengthAction, { label: string; tone: string }> = {
  mulai: { label: 'Mulai', tone: 'text-muted' },
  naik: { label: 'Naik', tone: 'text-ok' },
  'tambah-rep': { label: '+ rep', tone: 'text-tentir' },
  ulang: { label: 'Ulang', tone: 'text-muted' },
  turun: { label: 'Turun', tone: 'text-danger' },
  deload: { label: 'Deload', tone: 'text-uang' },
  ringan: { label: 'Ringan', tone: 'text-uang' },
  lewati: { label: 'Lewati', tone: 'text-faint' },
}

const RUN_LABEL: Record<RunType, string> = { easy: 'santai', long: 'panjang', kualitas: 'kualitas', tes: 'tes' }

const kg = (n: number) => `${formatNumber(n, 2)} kg`
const monthYear = (d: string) => `${MONTH_NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`
const paceRange = (r: [number, number] | null) => (r ? `${formatPace(r[0])}–${formatPace(r[1])}/km` : null)

function Bar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-track">
      <div className="h-full rounded-full bg-text bar-anim" style={{ width: `${pct}%` }} />
    </div>
  )
}

function Targets({ data }: { data: LatihanData }) {
  const bench = data.strength.find((s) => s.ex.id === '#ex:bench')
  const proj = data.benchProjection
  const est = data.runPlan.est5k
  return (
    <section className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="card">
        <div className="text-xs text-muted">Bench (perkiraan 1RM)</div>
        <div className="mt-1 text-[22px] font-semibold tabular-nums">
          {proj && proj.best > 0 ? kg(Math.round(proj.best * 10) / 10) : '–'}
          <span className="text-[13px] font-normal text-faint"> / {kg(data.targets.benchKg)}</span>
        </div>
        <Bar value={proj?.best ?? 0} max={data.targets.benchKg} />
        <p className="mt-2 text-xs text-muted">
          {!proj || proj.best === 0
            ? 'Catat sesi bench pertama untuk mulai.'
            : proj.weeks === 0
              ? 'Target tercapai. Naikkan target di Setelan latihan.'
              : bench?.plateau.stalled
                ? 'Stagnan 4 sesi: deload otomatis di sesi berikutnya.'
                : proj.date
                  ? `Dengan tren sekarang ±${proj.weeks} minggu (${monthYear(proj.date)}).`
                  : (bench?.history.length ?? 0) < 3
                    ? 'Perkiraan kapan target tercapai muncul setelah 3 sesi.'
                    : 'Tren 8 minggu terakhir masih datar.'}
        </p>
      </div>
      <div className="card">
        <div className="text-xs text-muted">Perkiraan 5K</div>
        <div className="mt-1 text-[22px] font-semibold tabular-nums">
          {est ? formatDuration(est) : '–'}
          <span className="text-[13px] font-normal text-faint"> / {formatDuration(data.targets.fiveKSec)}</span>
        </div>
        <Bar value={est ? data.targets.fiveKSec : 0} max={est ? Math.max(est, data.targets.fiveKSec) : 1} />
        <p className="mt-2 text-xs text-muted">
          {!est
            ? 'Catat satu lari tes/kualitas (3–21 km) untuk perkiraan.'
            : est <= data.targets.fiveKSec
              ? 'Sudah di bawah target.'
              : `Kurang ${formatDuration(est - data.targets.fiveKSec)}.${data.runPlan.stalled ? ' Perkiraan tidak membaik 3 minggu.' : ''}`}
        </p>
      </div>
      <div className="card">
        <div className="text-xs text-muted">Lari minggu ini</div>
        <div className="mt-1 text-[22px] font-semibold tabular-nums">
          {formatNumber(data.runDoneKm, 1)} km
          <span className="text-[13px] font-normal text-faint"> / {formatNumber(data.runPlan.targetKm, 1)} km</span>
        </div>
        <Bar value={data.runDoneKm} max={data.runPlan.targetKm} />
        <p className="mt-2 text-xs text-muted">
          {data.runPlan.recovery
            ? 'Minggu pemulihan.'
            : data.jaga >= 2
              ? `${data.jaga} jaga: volume ditahan.`
              : 'Naik maks. 10% dari minggu lalu.'}
        </p>
      </div>
    </section>
  )
}

function StrengthCard({
  data,
  onLog,
  onAdd,
  onDay,
}: {
  data: LatihanData
  onLog: () => void
  onAdd: () => void
  onDay: (d: string) => void
}) {
  const days = SPLITS[data.split].days
  return (
    <section className="card">
      <h2 className="card-title flex-wrap">
        <Dumbbell size={17} aria-hidden="true" /> Sesi beban berikutnya
        <span className="ml-auto flex gap-1.5">
          <button type="button" onClick={onAdd} className="btn-ghost -my-1 border border-line py-1.5">
            <Plus size={15} aria-hidden="true" /> Gerakan
          </button>
          <button type="button" onClick={onLog} className="btn-primary -my-1 py-1.5">
            <Plus size={15} aria-hidden="true" /> Catat
          </button>
        </span>
      </h2>
      {days.length > 1 && (
        <div role="radiogroup" aria-label="Hari program" className="mb-2 flex flex-wrap gap-1.5">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={data.programDay === d}
              onClick={() => onDay(d)}
              className={`chip py-1 ${data.programDay === d ? 'border-transparent bg-btn text-btn-text' : ''}`}
            >
              {d}
              {d === data.suggestedDay && <span className="opacity-60">berikutnya</span>}
            </button>
          ))}
        </div>
      )}
      {!data.dayStrength.length && (
        <p className="text-[13px] text-muted">Belum ada gerakan untuk hari {data.programDay}. Tambah dari katalog.</p>
      )}
      <ul>
        {data.dayStrength.map(({ ex, plan }) => (
          <li key={ex.id} className="border-t border-line py-2 first:border-t-0">
            <div className="flex items-baseline gap-2 text-[13.5px]">
              <span className="font-medium">{ex.name}</span>
              <span className={`text-xs font-medium ${ACTION[plan.action].tone}`}>{ACTION[plan.action].label}</span>
              <span className="ml-auto text-right tabular-nums">
                {plan.kg != null ? `${kg(plan.kg)} · ` : ''}
                {plan.sets > 0 ? `${plan.sets}×${plan.repMin}${plan.repMax > plan.repMin ? `–${plan.repMax}` : ''}` : '–'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted">{plan.reason}</p>
          </li>
        ))}
      </ul>
      <Fold label="Cara kerja" className="mt-1 border-t border-line">
        <p className="pb-1 text-xs text-faint">
          Beban naik hanya setelah semua set mencapai rep maks dan tidak terasa berat. Gagal 2× → turun 10%. e1RM datar 4 sesi → deload.
          Bosan atau stagnan berulang → ganti variasi (ketuk gerakan di Setelan latihan).
        </p>
      </Fold>
    </section>
  )
}

function RunCard({ data, onLog }: { data: LatihanData; onLog: () => void }) {
  const p = data.runPlan
  const easy = paceRange(p.easyPace)
  const tempo = paceRange(p.tempoPace)
  return (
    <section className="card">
      <h2 className="card-title">
        <Footprints size={17} aria-hidden="true" /> Rencana lari minggu ini
        <button type="button" onClick={onLog} className="btn-primary -my-1 ml-auto py-1.5">
          <Plus size={15} aria-hidden="true" /> Catat
        </button>
      </h2>
      <ul className="grid gap-1.5 text-[13.5px]">
        <li className="flex gap-2">
          <span className="text-muted">Volume</span>
          <span className="ml-auto tabular-nums">
            {formatNumber(p.targetKm, 1)} km · sisa {formatNumber(Math.max(0, p.targetKm - data.runDoneKm), 1)} km
          </span>
        </li>
        <li className="flex gap-2">
          <span className="text-muted">{p.easyRuns}× santai</span>
          <span className="ml-auto tabular-nums">{easy ?? 'bisa ngobrol'}</span>
        </li>
        {p.qualityRuns > 0 && (
          <li className="flex gap-2">
            <span className="text-muted">{p.qualityRuns}× kualitas (tempo 20 mnt)</span>
            <span className="ml-auto tabular-nums">{tempo ?? 'berat tapi terkontrol'}</span>
          </li>
        )}
      </ul>
      {p.notes.length > 0 && (
        <ul className="mt-2 grid gap-1 text-xs text-uang">
          {p.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <Fold label="Cara kerja" className="mt-1 border-t border-line">
        <p className="pb-1 text-xs text-faint">
          ±80% lari santai, sisanya kualitas. Tiap 4 minggu, setelah 3 minggu naik, satu minggu pemulihan. Tes 5K sebulan sekali untuk
          memperbarui pace.
        </p>
      </Fold>
    </section>
  )
}

/** Contoh 10 minggu (bukan data pengguna) untuk menunjukkan bentuk grafik sebelum ada sesi tercatat. */
const DEMO: ChartPoint[] = [60, 62, 63.5, 65, 66, 66, 64, 67.5, 69, 70.5].map((y, i) => ({
  x: addDays('2026-08-31', i * 7),
  y,
  note: i === 6 ? 'deload (85%)' : undefined,
}))

function Progress({ data, onEdit }: { data: LatihanData; onEdit: (ex: Exercise) => void }) {
  const rows = data.strength.filter((s) => s.history.length > 0)
  const hard = data.runs.filter((r) => r.run.type === 'tes' || r.run.type === 'kualitas')
  const options = [
    ...rows.filter((r) => inProgram(r.ex, data.split)).map((r) => ({ id: r.ex.id, label: r.ex.name })),
    ...(hard.length > 1 ? [{ id: 'lari', label: 'Lari 5K' }] : []),
  ]
  const [pick, setPick] = useState<string | null>(null)
  const chosen = options.find((o) => o.id === pick) ?? options.find((o) => o.id === '#ex:bench') ?? options[0]
  const row = rows.find((r) => r.ex.id === chosen?.id)
  const points: ChartPoint[] = row
    ? row.history.map((h) => ({
        x: h.date,
        y: Math.round(h.e1rm * 10) / 10,
        note: `${formatNumber(h.workKg, 2)} kg × ${h.entry.sets
          .filter(isWork)
          .map((s) => s.reps)
          .join(', ')}`,
      }))
    : chosen?.id === 'lari'
      ? hard.map((r) => ({
          x: r.date,
          y: Math.round(riegel(r.run.sec, r.run.km, 5)),
          note: `${formatNumber(r.run.km, 1)} km ${formatDuration(r.run.sec)}`,
        }))
      : []
  const record = ({ ex, history, plateau }: (typeof rows)[number]) => {
    const best = history.reduce((a, h) => (h.e1rm > a.e1rm ? h : a), history[0])
    return (
      <li key={ex.id} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
        <span className="flex-1 text-[13.5px]">
          {ex.name}
          <span className="block text-xs text-muted tabular-nums">
            rekor {formatNumber(best.workKg, 2)} kg ×{' '}
            {Math.max(...best.entry.sets.filter((s) => isWork(s) && s.kg >= best.workKg).map((s) => s.reps))} (e1RM{' '}
            {kg(Math.round(best.e1rm * 10) / 10)})
            {plateau.slopePerWeek != null && ` · ${plateau.slopePerWeek >= 0 ? '+' : ''}${formatNumber(plateau.slopePerWeek, 1)} kg/mgg`}
          </span>
          {plateau.stalled && (
            <button type="button" className="mt-0.5 text-xs text-uang underline underline-offset-2" onClick={() => onEdit(ex)}>
              Stagnan: ganti variasi?
            </button>
          )}
        </span>
        <Sparkline values={history.slice(-12).map((h) => h.e1rm)} label={`Tren e1RM ${ex.name}`} />
      </li>
    )
  }
  const inProg = rows.filter((r) => inProgram(r.ex, data.split))
  const others = rows.filter((r) => !inProgram(r.ex, data.split))
  return (
    <section className="card">
      <h2 className="card-title">Progres</h2>
      {!options.length ? (
        <>
          <div className="mb-1 flex items-center gap-2 text-xs text-muted">
            <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-medium">Contoh</span> begini nanti progres bench-mu tampil (bukan
            datamu)
          </div>
          <LineChart
            points={DEMO}
            target={{ y: data.targets.benchKg, label: `target ${data.targets.benchKg}` }}
            format={(v) => `${formatNumber(v, 1)}`}
            label="Contoh grafik perkiraan 1RM bench per minggu"
          />
          <p className="mt-2 text-xs text-faint">
            Tiap sesi yang kamu catat jadi satu titik perkiraan 1RM (dari set terberat). Garis naik = makin kuat; turunan kecil di tengah =
            minggu deload. Lari tes/kualitas jadi grafik perkiraan 5K. Di bawahnya ada rekor tiap gerakan dan laju kg/minggu.
          </p>
        </>
      ) : (
        <>
          {options.length > 1 && (
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
              {options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={chosen?.id === o.id}
                  onClick={() => setPick(o.id)}
                  className={`chip shrink-0 py-1 ${chosen?.id === o.id ? 'border-transparent bg-btn text-btn-text' : ''}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {points.length >= 2 ? (
            chosen?.id === 'lari' ? (
              <LineChart
                points={points}
                target={{ y: data.targets.fiveKSec, label: `target ${formatDuration(data.targets.fiveKSec)}` }}
                format={formatDuration}
                color="var(--color-pulih)"
                label="Perkiraan waktu 5K dari lari tes/kualitas"
                lowerIsBetter
              />
            ) : (
              <LineChart
                points={points}
                target={chosen?.id === '#ex:bench' ? { y: data.targets.benchKg, label: `target ${data.targets.benchKg}` } : undefined}
                format={(v) => `${formatNumber(v, 1)}`}
                label={`Perkiraan 1RM ${chosen?.label} (kg) per sesi`}
              />
            )
          ) : (
            <p className="text-[13px] text-muted">Grafik muncul setelah 2 sesi {chosen?.label}.</p>
          )}
          <Fold label="Rekor & laju" hint={`${inProg.length} gerakan`} className="mt-2 border-t border-line">
            <ul>{inProg.map(record)}</ul>
            {others.length > 0 && (
              <Fold label="Di luar program" hint={`${others.length} gerakan`} className="border-t border-line">
                <ul>{others.map(record)}</ul>
              </Fold>
            )}
          </Fold>
        </>
      )}
    </section>
  )
}

function describeRun(w: Workout): string {
  const run = w.run
  return run
    ? `${formatNumber(run.km, 1)} km · ${formatDuration(run.sec)} · ${formatPace(run.sec / run.km)}/km · ${RUN_LABEL[run.type]}`
    : ''
}

/** Satu baris per gerakan: beban kerja tertinggi × rep tiap set kerja. */
function entryLines(w: Workout, names: Map<string, string>): string[] {
  return w.entries.map((e) => {
    const work = e.sets.filter(isWork)
    const shown = work.length ? work : e.sets
    const top = Math.max(...shown.map((s) => s.kg))
    return `${names.get(e.exerciseId) ?? 'Gerakan'} ${formatNumber(top, 2)}×${shown.map((s) => s.reps).join('/')}`
  })
}

const RECENT_SHOWN = 3

function Recent({ data }: { data: LatihanData }) {
  const toast = useToast()
  const names = new Map(data.exercises.map((e) => [e.id, e.name]))
  const sel = useSelection(data.recent)
  const [all, setAll] = useState(false)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const flip = (id: string) =>
    setOpened((o) => {
      const next = new Set(o)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const shown = all || sel.active ? data.recent : data.recent.slice(0, RECENT_SHOWN)
  const removeSelected = async () => {
    const rows = await deleteWorkouts(sel.ids)
    sel.exit()
    toast({
      message: `${rows.length} sesi dihapus.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void restoreWorkouts(rows) },
    })
  }
  const remove = async (id: string) => {
    const w = await deleteWorkout(id)
    if (w) toast({ message: 'Sesi dihapus.', action: { label: 'Urungkan', onClick: () => void restoreWorkout(w) } })
  }
  return (
    <section className="card">
      <h2 className="card-title">
        Riwayat
        <span className="ml-auto">
          <SelectToggle sel={sel} total={data.recent.length} />
        </span>
      </h2>
      {!data.recent.length && <p className="text-[13px] text-muted">Belum ada.</p>}
      <ul>
        {shown.map((w) => {
          const lines = w.kind === 'beban' ? entryLines(w, names) : []
          const open = opened.has(w.id)
          const head = (
            <>
              <span className="text-xs text-muted">{formatDateShort(w.date)}</span>
              <span className="flex items-center gap-1">
                <span className="flex-1">{w.kind === 'lari' ? describeRun(w) : `${w.day ?? 'Beban'} · ${lines.length} gerakan`}</span>
                {w.kind === 'beban' && !sel.active && (
                  <ChevronDown
                    size={14}
                    aria-hidden="true"
                    className={`shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`}
                  />
                )}
              </span>
            </>
          )
          return (
            <li
              key={w.id}
              className="flex items-start gap-2 border-t border-line py-2 first:border-t-0"
              onClick={sel.active ? () => sel.toggle(w.id) : undefined}
            >
              {sel.active && (
                <button type="button" aria-pressed={sel.has(w.id)} aria-label={`Pilih sesi ${formatDateShort(w.date)}`} className="mt-0.5">
                  <SelectBox checked={sel.has(w.id)} />
                </button>
              )}
              {w.kind === 'lari' ? (
                <Footprints size={15} className="mt-0.5 shrink-0 text-pulih" aria-hidden="true" />
              ) : (
                <Dumbbell size={15} className="mt-0.5 shrink-0 text-tentir" aria-hidden="true" />
              )}
              <span className="flex-1 text-[13px]">
                {w.kind === 'beban' && !sel.active ? (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${formatDateShort(w.date)} ${w.day ?? 'Beban'}, ${open ? 'tutup' : 'buka'} rincian`}
                    onClick={() => flip(w.id)}
                    className="block w-full text-left"
                  >
                    {head}
                  </button>
                ) : (
                  <span className="block">{head}</span>
                )}
                {open && !sel.active && (
                  <ul className="mt-1 grid gap-0.5 text-muted">
                    {lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                )}
                {w.note && <span className="block text-xs text-faint">{w.note}</span>}
              </span>
              {!sel.active && (
                <button type="button" className="btn-ghost p-1.5" onClick={() => void remove(w.id)} aria-label="Hapus sesi">
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {data.recent.length > RECENT_SHOWN && !sel.active && (
        <button type="button" className="btn-ghost mt-1 w-full justify-center text-[13px]" onClick={() => setAll((a) => !a)}>
          {all ? 'Lebih sedikit' : `Lihat semua (${data.recent.length})`}
        </button>
      )}
      <SelectBar sel={sel} total={data.recent.length}>
        <BulkDelete count={sel.count} onConfirm={() => void removeSelected()} />
      </SelectBar>
    </section>
  )
}

function Settings({ data, setEditing, startNew }: { data: LatihanData; setEditing: (ex: Exercise) => void; startNew: () => void }) {
  const toast = useToast()
  const time = (field: 'fiveKSec' | 'tenKSec', label: string) => (
    <label className="text-xs text-muted">
      {label}
      <input
        className="field mt-1"
        inputMode="numeric"
        defaultValue={formatDuration(data.targets[field])}
        onBlur={(e) => {
          const sec = parseDuration(e.target.value)
          if (sec) void saveTargets({ [field]: sec })
        }}
      />
    </label>
  )
  const active = data.exercises.filter((e) => !e.archived)
  const archived = data.exercises.filter((e) => e.archived)
  const days = SPLITS[data.split].days
  const outside = active.filter((e) => !inProgram(e, data.split))
  const compose = async () => {
    if (!data.seed) return
    const saved = await applyProgram(data.split, data.seed, active)
    toast({
      message: 'Program disusun dari sesi yang sudah dicatat.',
      action: { label: 'Urungkan', onClick: () => void undoProgram(saved) },
    })
  }
  const item = (ex: Exercise) => (
    <li key={ex.id}>
      <button
        type="button"
        onClick={() => setEditing(ex)}
        className="flex w-full items-center gap-2 border-t border-line py-2 text-left text-[13.5px] first:border-t-0"
      >
        <span className="flex-1">
          {ex.name}
          <span className="ml-1.5 text-[11px] text-faint">{MUSCLE_LABELS[muscleOf(ex)]}</span>
        </span>
        <span className="text-xs text-muted tabular-nums">
          {ex.sets}×{ex.repMin}–{ex.repMax} · +{formatNumber(ex.increment, 2)} kg
        </span>
      </button>
    </li>
  )
  return (
    <section className="card">
      <h2 className="card-title">Setelan latihan</h2>
      <div className="mb-1.5 text-xs text-muted">Program beban</div>
      <div role="radiogroup" aria-label="Program beban" className="flex rounded-full bg-surface-2 p-[3px]">
        {(Object.keys(SPLITS) as TrainingSplit[]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={data.split === k}
            onClick={() => void saveSplit(k)}
            className={`flex-1 rounded-full px-2 py-1.5 text-[12.5px] ${data.split === k ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
          >
            {SPLITS[k].label}
          </button>
        ))}
      </div>
      <p className="mt-1.5 mb-4 text-xs text-faint">{SPLITS[data.split].hint}</p>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-muted">
          Target bench (kg)
          <input
            className="field mt-1"
            inputMode="decimal"
            defaultValue={data.targets.benchKg}
            onBlur={(e) => {
              const v = Number(e.target.value.replace(',', '.'))
              if (v > 0 && v < 400) void saveTargets({ benchKg: v })
            }}
          />
        </label>
        {time('fiveKSec', 'Target 5K')}
        {time('tenKSec', 'Target 10K')}
      </div>
      <div className="mt-4 mb-1 flex items-center text-xs font-medium tracking-wide text-faint uppercase">
        Gerakan
        <button type="button" className="btn-ghost ml-auto py-1 normal-case" onClick={startNew}>
          <Plus size={14} aria-hidden="true" /> Tambah
        </button>
      </div>
      {!data.configured && data.seed && (
        <div className="mb-1 rounded-xl bg-surface-2 p-3 text-[13px]">
          <p className="text-muted">Program belum diatur: tiap hari memuat semua gerakan seotot. Susun dari sesi yang sudah kamu catat?</p>
          <button type="button" className="btn-primary mt-2 py-1.5" onClick={() => void compose()}>
            Susun dari riwayat
          </button>
        </div>
      )}
      {!data.configured && !data.seed && (
        <p className="mb-1 text-xs text-faint">Ketuk gerakan untuk memilih hari programnya (Atas, Bawah, dll.).</p>
      )}
      <div>
        {days.map((d) => {
          const list = active.filter((e) => inDay(e, data.split, d))
          return (
            <Fold
              key={d}
              label={days.length > 1 ? d : 'Semua gerakan'}
              hint={`${list.length} gerakan`}
              className="border-t border-line first:border-t-0"
            >
              {list.length ? <ul>{list.map(item)}</ul> : <p className="pb-2 text-xs text-muted">Belum ada gerakan untuk hari ini.</p>}
            </Fold>
          )
        })}
        {outside.length > 0 && (
          <Fold label="Gerakan lain" hint={`${outside.length} gerakan`} className="border-t border-line">
            <p className="pb-1 text-xs text-faint">
              Tidak dipakai di program ini (riwayatnya tetap). Ketuk untuk memasukkannya ke sebuah hari.
            </p>
            <ul>{outside.map(item)}</ul>
          </Fold>
        )}
        {archived.length > 0 && (
          <Fold label="Diarsipkan" hint={`${archived.length}`} className="border-t border-line">
            <ul className="pb-1">
              {archived.map((ex) => (
                <li key={ex.id}>
                  <button type="button" className="py-1 text-[13px] text-muted hover:text-text" onClick={() => setEditing(ex)}>
                    {ex.name}
                  </button>
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </div>
    </section>
  )
}

export function LatihanPage() {
  const today = useToday()
  const [day, setDay] = useState<string | null>(null)
  const data = useLatihan(today, day)
  const [form, setForm] = useState<'beban' | 'lari' | null>(null)
  const [catalog, setCatalog] = useState(false)
  const [editing, setEditing] = useState<Exercise | null>(null)
  // Program sudah diatur: gerakan baru langsung masuk hari yang sedang dibuka.
  const programOf = data?.configured ? { [data.split]: [data.programDay] } : undefined
  const startNew = () => {
    if (!data) return
    const ex = newExercise(Math.max(0, ...data.exercises.map((e) => e.order)) + 1)
    setEditing(programOf ? { ...ex, program: programOf } : ex)
  }
  return (
    <>
      <PageTop title="Latihan" />
      <h1 className="mt-4 text-[26px] font-semibold tracking-tight md:hidden">Latihan</h1>
      {data && (
        <>
          <p className={`mt-2 text-[13px] md:mt-3 ${READY[data.ready].tone}`}>
            Hari ini: {READY[data.ready].label}
            {data.dayType == null && <span className="text-faint"> (tipe hari belum dipilih)</span>}
          </p>
          <Targets data={data} />
          <div className="stagger mt-3 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
            <WeekPlan
              today={today}
              onLog={(kind, programDay) => {
                if (kind === 'beban' && programDay) setDay(programDay)
                setForm(kind)
              }}
            />
            <StrengthCard data={data} onLog={() => setForm('beban')} onAdd={() => setCatalog(true)} onDay={setDay} />
            <RunCard data={data} onLog={() => setForm('lari')} />
            <Progress data={data} onEdit={setEditing} />
            <Recent data={data} />
            <Settings data={data} setEditing={setEditing} startNew={startNew} />
          </div>
          <StrengthForm open={form === 'beban'} onClose={() => setForm(null)} today={today} data={data} />
          <CatalogSheet
            open={catalog}
            exercises={data.exercises}
            onClose={() => setCatalog(false)}
            program={programOf}
            onCustom={startNew}
          />
          <ExerciseEditor exercise={editing} existing={data.exercises} split={data.split} onClose={() => setEditing(null)} />
          <RunForm open={form === 'lari'} onClose={() => setForm(null)} today={today} />
        </>
      )}
    </>
  )
}
