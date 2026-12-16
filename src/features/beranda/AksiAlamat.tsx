import { useEffect, useRef, useState } from 'react'
import { navigate } from '../../app/router'
import { useBeranda } from './data'
import { useCheckpoint, type CheckpointAksi } from './useCheckpoint'

/** Menjalankan satu aksi checkpoint dari alamat, lalu melepas dirinya setelah lembar yang terbuka ditutup. */
export function AksiCheckpoint({ aksi, today, onDone }: { aksi: CheckpointAksi; today: string; onDone: () => void }) {
  const data = useBeranda(today)
  if (!data) return null
  return <Run aksi={aksi} data={data} onDone={onDone} />
}

function Run({ aksi, data, onDone }: { aksi: CheckpointAksi; data: NonNullable<ReturnType<typeof useBeranda>>; onDone: () => void }) {
  const c = useCheckpoint(data)
  const [ran, setRan] = useState(false)
  const started = useRef(false)
  const run = c.run
  useEffect(() => {
    if (started.current) return
    started.current = true
    navigate('beranda')
    void run(aksi).finally(() => setRan(true))
  }, [aksi, run])
  useEffect(() => {
    if (ran && !c.plan && !c.tentir) onDone()
  }, [ran, c.plan, c.tentir, onDone])
  return c.sheets
}
