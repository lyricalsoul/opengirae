import { join } from 'node:path'
import { rawClient } from '@girae/common/queue'

// the generator redraws an image after ten minutes, under the same name
const FILE_ID_TTL_SECONDS = 10 * 60

export const fileIdKey = (name: string) => `telegramFile:${name}`

export type GeneratedMedia = { name: string; source: string | Blob }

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

export const rememberFileId = (name: string, fileId: string) => rawClient.set(fileIdKey(name), fileId, { EX: FILE_ID_TTL_SECONDS })
export const forgetFileId = (name: string) => rawClient.del(fileIdKey(name))
