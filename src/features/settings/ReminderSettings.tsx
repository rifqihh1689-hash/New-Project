import { BellRing } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useToast } from '../../components/toast-context'
import { currentSubscription, disablePush, enablePush, pushSupport } from '../../lib/push'

/** Setelan pengingat: check-in malam (30 menit sebelum tidur) dan jam tidur pagi, diam saat jaga/pasca. */
export function ReminderSettings() {
  const toast = useToast()
  const support = pushSupport()
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    void currentSubscription().then((s) => alive && setOn(!!s))
    return () => {
      alive = false
    }
  }, [])
  const toggle = async () => {
    setBusy(true)
    try {
      if (on) {
        await disablePush()
        setOn(false)
        toast({ message: 'Pengingat dimatikan di perangkat ini.' })
      } else {
        await enablePush()
        setOn(true)
        toast({ message: 'Pengingat aktif di perangkat ini.' })
      }
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card">
      <h2 className="card-title">
        <BellRing size={17} aria-hidden="true" /> Pengingat
      </h2>
      <p className="text-[13px] leading-relaxed text-muted">
        Malam: 30 menit sebelum jam tidur di ritme, bila belum check-in. Pagi: 1 jam setelah bangun, bila jam tidur semalam belum diisi.
        Diam saat jaga dan pasca-jaga.
      </p>
      {support === 'install' && (
        <p className="mt-3 text-[13px] text-muted">
          Di iPhone/iPad, pengingat hanya bisa dari Qawwam yang dibuka lewat <b className="text-text">Layar Utama</b>: Safari → Bagikan →
          Tambah ke Layar Utama, lalu buka dari ikon itu dan aktifkan di sini.
        </p>
      )}
      {support === 'unsupported' && <p className="mt-3 text-[13px] text-muted">Peramban ini belum mendukung notifikasi web.</p>}
      {support === 'ok' && (
        <button
          type="button"
          className={`mt-3 w-full py-2.5 ${on ? 'btn-ghost border border-line' : 'btn-primary'}`}
          disabled={busy || on === null}
          onClick={() => void toggle()}
        >
          {on ? 'Matikan pengingat di perangkat ini' : 'Aktifkan pengingat di perangkat ini'}
        </button>
      )}
      <p className="mt-2 text-xs text-faint">Pengingat butuh sinkron aktif: server membaca status check-in dari data yang tersinkron.</p>
    </section>
  )
}
