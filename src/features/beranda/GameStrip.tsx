import { Gift } from 'lucide-react'
import { formatMultiplier } from '../../domain/sleep'
import { formatNumber } from '../../lib/format'
import type { BerandaData } from './data'
import { RollingNumber } from '../../components/RollingNumber'

/**
 * Strip permainan: kemajuan hari ini menuju lolos (≥ passPct isi hari), streak, level, XP, pengali tidur.
 * Kemajuan hari ini dan streak tampil juga di HP: dua hal itulah alasan untuk mengisi setiap hari.
 */
export function GameStrip({ data }: { data: BerandaData }) {
  const { level, snap, streak, rules } = data
  const r = snap.result
  const levelPct = Math.round((level.into / level.need) * 100)
  const typed = !!snap.day?.type
  const need = r.total ? Math.max(1, Math.ceil((r.total * rules.passPct) / 100 - 1e-9)) : 0
  const dayPct = r.total ? Math.min(100, Math.round((r.doneCount / r.total) * 100)) : 0
  const passed = typed && r.pass
  // Jaga dan pasca-jaga tidak memutus streak, jadi di hari itu streak "aman" tanpa syarat lolos.
  const safe = r.effType === 'jaga' || r.effType === 'pasca'

  let mult: string
  if (!typed) mult = 'pilih tipe hari'
  else if (r.effType === 'pasca') mult = 'pasca-jaga'
  else if (r.effType === 'jaga') mult = `jaga ${formatMultiplier(r.mult)}`
  else if (r.multMissing) mult = `tidur belum diisi ${formatMultiplier(r.mult)}`
  else mult = `tidur ${formatMultiplier(r.mult)}`

  let dayLine: string
  if (!typed) dayLine = 'Pilih tipe hari dulu'
  else if (!r.total) dayLine = 'Belum ada isi hari ini'
  else if (passed) dayLine = `Lolos · ${r.doneCount} dari ${r.total}`
  else dayLine = `${r.doneCount} dari ${r.total} · lolos di ${need}`

  return (
    <div className="mb-3.5 rounded-[14px] border border-line bg-surface px-3.5 py-3 text-[13px] text-muted sm:px-4">
      <div className="flex items-center gap-3">
        <a
          href="#/hadiah"
          className="relative grid size-[34px] shrink-0 place-items-center rounded-full text-[12px] font-bold text-text"
          style={{ background: `conic-gradient(var(--ok) ${levelPct}%, var(--track) 0)` }}
          aria-label={`Level ${level.level}, ${formatNumber(level.into)} dari ${formatNumber(level.need)} XP menuju level berikutnya`}
        >
          <span className="absolute inset-[3px] rounded-full bg-surface" aria-hidden="true" />
          <span className="relative" aria-hidden="true">
            {level.level}
          </span>
        </a>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className={`font-semibold ${passed ? 'text-ok' : 'text-text'}`}>{dayLine}</span>
            <span className="shrink-0 tabular-nums">
              <b className="font-semibold text-text">
                <RollingNumber value={r.xp} format={(n) => String(Math.round(n))} />
              </b>{' '}
              XP
            </span>
          </div>
          <div
            className="relative mt-1.5 h-[6px] rounded-full bg-track"
            role="progressbar"
            aria-label="Isi hari ini menuju lolos"
            aria-valuenow={r.doneCount}
            aria-valuemin={0}
            aria-valuemax={r.total || 1}
            aria-valuetext={dayLine}
          >
            <i
              className={`block h-full rounded-full transition-[width] duration-500 ${passed ? 'bg-ok' : 'bg-text'}`}
              style={{ width: `${dayPct}%` }}
            />
            {/* Garis ambang lolos. */}
            {r.total > 0 && !passed && (
              <span
                aria-hidden="true"
                className="absolute -top-[3px] -bottom-[3px] w-[2px] rounded-full bg-muted"
                style={{ left: `calc(${rules.passPct}% - 1px)` }}
              />
            )}
          </div>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span>
          Streak <b className="font-semibold text-text tabular-nums">{streak.current} hari</b>
          {typed && <span>{safe ? ` · aman (${r.effType === 'pasca' ? 'pasca-jaga' : 'jaga'})` : passed ? ' · terjaga' : ''}</span>}
        </span>
        <span
          className="rounded-full px-2.5 py-[3px] font-semibold text-uang-ink"
          style={{ background: 'color-mix(in srgb, var(--color-uang) 16%, transparent)' }}
        >
          {mult}
        </span>
        {data.tokens > 0 && (
          <a
            href="#/hadiah"
            className="flex items-center gap-1.5 rounded-full px-2.5 py-[3px] font-semibold text-ok"
            style={{ background: 'color-mix(in srgb, var(--ok) 14%, transparent)' }}
          >
            <Gift size={13} aria-hidden="true" /> {data.tokens} token
          </a>
        )}
        <span className="ml-auto hidden tabular-nums sm:inline">
          Level {level.level} · {formatNumber(level.into)} / {formatNumber(level.need)} XP
        </span>
      </div>
    </div>
  )
}
