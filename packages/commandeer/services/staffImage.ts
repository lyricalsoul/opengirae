import { UsersDB } from '@girae/database/users'
import { AuditDB } from '@girae/database/audit'
import { reply } from '@girae/common/dbos/messaging'
import { uploadFromUrl } from '@girae/common/utilities/storage'
import type { IncomingCommand } from '@girae/common/commands/types'

interface ImageUpdate {
  upload: string | ((photoUrl: string) => Promise<string>)
  save: (url: string) => Promise<unknown>
  audit: [action: string, details: Record<string, unknown>]
  done: string
}

// the body of the staff commands that set an image from the message or the one it replies to. `upload` is a folder, or how to upload
export async function updateImage(ctx: IncomingCommand, { upload, save, audit, done }: ImageUpdate) {
  const photoUrl = ctx.message.photoUrl ?? ctx.message.replyTo?.photoUrl
  if (!photoUrl) {
    await reply(ctx, 'Não encontrei nenhuma foto na mensagem ou na resposta.')
    return
  }

  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return

  const url = typeof upload === 'string' ? await uploadFromUrl(photoUrl, upload) : await upload(photoUrl)
  await save(url)
  await AuditDB.log(user.id, ...audit)
  await reply(ctx, { content: done, photoUrl: url })
}
