/*
 * Pengingat Levelo.
 * - Push berisi (pengingat jadwal): JSON {title, body, tag, url}, sudah didekripsi oleh browser.
 * - Push kosong (check-in malam / jam tidur pagi): teksnya ditentukan dari jam WIB saat diterima.
 */
function readNotice(event) {
  try {
    const n = event.data && event.data.json()
    return n && typeof n.title === 'string' ? n : null
  } catch {
    return null
  }
}

self.addEventListener('push', (event) => {
  const notice = readNotice(event)
  if (notice) {
    const scope = self.registration.scope
    event.waitUntil(
      self.registration.showNotification(notice.title, {
        body: notice.body || '',
        tag: notice.tag || 'levelo-jadwal',
        icon: `${scope}pwa-192x192.png`,
        badge: `${scope}favicon-64x64.png`,
        data: { url: `${scope}${notice.url || ''}` },
      }),
    )
    return
  }
  const hour = (new Date().getUTCHours() + 7) % 24
  const pagi = hour >= 3 && hour < 12
  const title = pagi ? 'Isi jam tidur semalam?' : 'Check-in malam, ±1 menit?'
  const body = pagi
    ? 'Tidur yang tidak diisi dihitung paling rendah. Ketuk untuk mengisi.'
    : "Tidur, habit, mutaba'ah, besok, dan suasana hati. Lalu istirahat."
  const scope = self.registration.scope
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: pagi ? 'qawwam-pagi' : 'qawwam-malam',
      icon: `${scope}pwa-192x192.png`,
      badge: `${scope}favicon-64x64.png`,
      data: { url: `${scope}#/?checkin` },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.navigate(url)
          return c.focus()
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})
