const MAX_INPUT = 10 * 1024 * 1024
const MAX_SIDE = 800

/** Kecilkan gambar (sisi terpanjang 800px, WebP) sebelum disimpan supaya ringan di perangkat dan cloud. */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Berkas harus berupa gambar.')
  if (file.size > MAX_INPUT) throw new Error('Gambar terlalu besar (maks. 10 MB).')
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Gambar tidak bisa diproses di perangkat ini.')
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const blob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.8))
  const out = (await blob('image/webp')) ?? (await blob('image/jpeg'))
  if (!out) throw new Error('Gambar tidak bisa diproses di perangkat ini.')
  return out
}
