import type { PendingResponse } from '@girae/common/commands/types'

// discord's answer. 4xx is about the message itself, except 429, which the library already waits for
const discordRefused = (err: any) => err?.cause?.status >= 400 && err.cause.status < 500 && err.cause.status !== 429

export const isPermanentSendError = (err: any) =>
  discordRefused(err) || err?.code === 403 || /not enough rights|kicked from the (?:super)?group|bot was blocked by the user|message is not modified|message to (?:be replied|edit) not found|query is too old|canceled by new edit message request|wrong type of the web page content|message caption is too long|chat not found/i.test(err?.message ?? '')

export const extractRetryAfter = (err: any): number | undefined => {
  const structured = err?.parameters?.retry_after
  if (typeof structured === 'number') return structured
  const parsed = Number(err?.message?.match(/retry after (\d+)/i)?.[1])
  return isNaN(parsed) ? undefined : parsed
}

// the same message as text, for when the image is refused: better than no answer. An edit keeps the old image.
export const withoutMedia = (response: PendingResponse, err: any): PendingResponse | undefined =>
  response.content && response.photoUrl && (discordRefused(err) || /failed to get http url content|wrong type of the web page content/i.test(err?.message ?? ''))
    ? { ...response, method: response.method.startsWith('edit') ? 'editMessageText' : 'sendMessage', photoUrl: undefined }
    : undefined
