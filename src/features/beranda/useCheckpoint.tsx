import { useState } from 'react'
import { useClockMinutes } from '../../app/useToday'
import { useToast } from '../../components/toast-context'
import { markNow, markWake, undoMark } from '../../db/checkpoint'
import { setMarks } from '../../db/daily'
import { nearestSession } from '../../domain/checkpoint'
import { formatHours } from '../../domain/time'
import type { DayMarks } from '../../types'
import { AfterStaseSheet } from './AfterStaseSheet'
import type { BerandaData } from './data'
import { TentirFinish } from './TentirFinish'

/** Alamat aksi (`?aksi=...`) yang menjalankan checkpoint yang sama dengan tombolnya. */
export type CheckpointAksi = 'pulang' | 'tentir' | 'tidur' | 'bangun'

/** Logika checkpoint harian, dipakai kartu di Beranda dan alamat aksi (Shortcuts iPhone). */
export function useCheckpoint(data: BerandaData) {
  const toast = useToast()
  const minutes = useClockMinutes()
  const [plan, setPlan] = useState(false)
  const [tentir, setTentir] = useState(false)
  const [pick, setPick] = useState(0)
  const marks: DayMarks = data.snap.day?.marks ?? {}
  const type = data.scheduleInput.type
  const todays = data.tentir.sessions.filter((s) => s.date === data.today)
  const sorted = [...todays].sort((a, b) => (a.start ?? '99.99').localeCompare(b.start ?? '99.99'))
  const chosen = sorted.length > 1 ? sorted[pick % sorted.length] : nearestSession(todays, minutes)
  const yTidur = data.yesterday?.marks?.tidur
  const canWake = !!yTidur && !marks.bangun && minutes >= 180 && minutes < 14 * 60
  const canSleep = !marks.tidur && (minutes >= 17 * 60 || minutes < 180)

  const clear = (key: keyof DayMarks) => void setMarks(data.today, { [key]: null })
  const flash = (message: string, undo?: Parameters<typeof undoMark>[0]) =>
    toast({ message, ...(undo ? { action: { label: 'Urungkan', onClick: () => void undoMark(undo) } } : {}) })

  const finishStase = async () => {
    const undo = await markNow(data.today, 'pulang')
    flash('Pulang tercatat. Qailulah & blok belajar ikut bergeser.', undo)
    setPlan(true)
  }
  const finishTentir = async () => {
    if (!marks.tentirSelesai) await markNow(data.today, 'tentirSelesai')
    setTentir(true)
  }
  const sleepNow = async () => {
    const undo = await markNow(data.today, 'tidur')
    flash('Jam tidur tercatat. Besok pagi ketuk "Bangun" untuk menghitung total tidur.', undo)
  }
  const wake = async () => {
    const r = await markWake(data.today)
    const msg =
      r.hours == null
        ? 'Jam bangun tercatat, tapi jam tidur kemarin tidak masuk akal. Isi manual di kartu Tidur.'
        : r.applied
          ? `Tidur malam ${formatHours(r.hours)} tercatat.`
          : `Tidur malam sudah diisi (${formatHours(r.sleepNight ?? 0)}); hitungan dari jam: ${formatHours(r.hours)}, tidak menimpa.`
    flash(msg, r.undo)
  }

  /** Jalankan satu aksi dari alamat. Aksi yang tidak berlaku hari ini dijawab dengan toast, bukan error. */
  const run = async (aksi: CheckpointAksi) => {
    if (aksi === 'pulang') {
      if (type !== 'stase') return flash('Hari ini bukan hari stase: Selesai stase tidak berlaku.')
      if (marks.pulang) {
        flash(`Pulang sudah tercatat ${marks.pulang}.`)
        return setPlan(true)
      }
      return finishStase()
    }
    if (aksi === 'tentir') {
      if (!todays.length && !marks.tentirSelesai) return flash('Tidak ada sesi tentir hari ini.')
      return finishTentir()
    }
    if (aksi === 'tidur') {
      if (marks.tidur) return flash(`Jam tidur sudah tercatat ${marks.tidur}.`)
      return sleepNow()
    }
    if (marks.bangun) return flash(`Jam bangun sudah tercatat ${marks.bangun}.`)
    return wake()
  }

  const sheets = (
    <>
      <AfterStaseSheet data={data} open={plan} onClose={() => setPlan(false)} />
      {tentir && <TentirFinish today={data.today} draft={chosen} onClose={() => setTentir(false)} />}
    </>
  )
  return {
    plan,
    tentir,
    marks,
    type,
    todays,
    sorted,
    chosen,
    yTidur,
    canWake,
    canSleep,
    clear,
    setPlan,
    setPick,
    pick,
    finishStase,
    finishTentir,
    sleepNow,
    wake,
    run,
    sheets,
  }
}
