import { join } from 'node:path'
import { rawClient } from '@girae/common/queue'

// the generator redraws an image after ten minutes, under the same name
const FILE_ID_TTL_SECONDS = 10 * 60

export const fileIdKey = (name: string) => `telegramFile:${name}`

export type GeneratedMedia = { name: string; source: string | Bun.BunFile }

// what the generator made is read from the volume we share with it: telegram takes over a second to download it by url, and sometimes gives up.
// source is a file id if telegram already has it. undefined means send the url.
export async function findGeneratedMedia(url: string): Promise<GeneratedMedia | undefined> {
  const dir = process.env.GENERATED_MEDIA_DIR
  const name = /\/results\/([\w-]+\.\w+)$/.exec(url)?.[1]
  if (!dir || !name) return

  const fileId = await rawClient.get(fileIdKey(name))
  if (fileId) return { name, source: fileId }

  const file = Bun.file(join(dir, name))
  return await file.exists() ? { name, source: file } : undefined
}

// telegram doesn't look inside big videos, and shows them as a square unless told their size.
// the generator writes it in the first track's header (tkhd), right at the start of the file
export async function videoSize(file: Bun.BunFile): Promise<{ width: number; height: number } | undefined> {
  const head = Buffer.from(await file.slice(0, 1024).arrayBuffer())
  const at = head.indexOf('tkhd')
  if (at < 0 || at + 88 > head.length) return
  const [width, height] = [head.readUInt16BE(at + 80), head.readUInt16BE(at + 84)]
  return width && height ? { width, height } : undefined
}

export const rememberFileId = (name: string, fileId: string) => rawClient.set(fileIdKey(name), fileId, { EX: FILE_ID_TTL_SECONDS })
export const forgetFileId = (name: string) => rawClient.del(fileIdKey(name))
