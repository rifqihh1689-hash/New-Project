import type { Flashcard } from '../types'
import { dayKey } from '../domain/time'
import {
  db,
  SCHEMA_V1,
  SCHEMA_V2_ADDITIONS,
  SCHEMA_V3_ADDITIONS,
  SCHEMA_V4_ADDITIONS,
  SCHEMA_V5_ADDITIONS,
  SCHEMA_V6_ADDITIONS,
  SCHEMA_V7_ADDITIONS,
  SCHEMA_V8_ADDITIONS,
  SCHEMA_V9_ADDITIONS,
} from './db'

export const BACKUP_APP = 'qawwam'
export const BACKUP_VERSION = 1

export type BackupFile = {
  app: typeof BACKUP_APP
  version: number
  exportedAt: string
  data: Record<string, unknown[]>
}

/** Semua tabel apa adanya. Data milikmu: tetap bisa dibawa keluar walau sudah sinkron. */
const toDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

/** Blob tidak bisa masuk JSON: gambar kartu disimpan sebagai data-URL supaya backup tidak kehilangan gambar. */
export async function inlineImages(c: Flashcard): Promise<unknown> {
  const { frontImage, backImage, ...rest } = c
  return {
    ...rest,
    ...(frontImage ? { frontImage: await toDataUrl(frontImage) } : {}),
    ...(backImage ? { backImage: await toDataUrl(backImage) } : {}),
  }
}

export async function createBackup(now: Date = new Date()): Promise<BackupFile> {
  const data: Record<string, unknown[]> = {}
  for (const name of [
    ...Object.keys(SCHEMA_V1),
    ...Object.keys(SCHEMA_V2_ADDITIONS),
    ...Object.keys(SCHEMA_V3_ADDITIONS),
    ...Object.keys(SCHEMA_V4_ADDITIONS),
    ...Object.keys(SCHEMA_V5_ADDITIONS),
    ...Object.keys(SCHEMA_V6_ADDITIONS),
    ...Object.keys(SCHEMA_V7_ADDITIONS),
    ...Object.keys(SCHEMA_V8_ADDITIONS),
    ...Object.keys(SCHEMA_V9_ADDITIONS),
  ])
    data[name] = await db.table(name).toArray()
  data.flashcards = await Promise.all((data.flashcards as Flashcard[]).map(inlineImages))
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), data }
}

export function backupFileName(nowMs: number = Date.now()): string {
  return `qawwam-${dayKey(nowMs)}.json`
}
