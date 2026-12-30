import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import type { ButtonSpec } from '@girae/common/dbos/messaging'
import type { Replies } from '@girae/common/replies'
import { dmUser } from '../users/dm'

export const alertButton = ({ t }: Replies, turn: 'on' | 'off'): ButtonSpec =>
  ({ text: t.girar.alert[turn === 'on' ? 'turnOn' : 'turnOff'], quickView: { handler: 'draws-alert', arg: turn } })

export const drawButton = ({ t }: Replies): ButtonSpec => ({ text: t.girar.alert.draw, runCommand: { name: 'girar', args: [] } })

export async function sendDrawsFull(userIds: number[]): Promise<void> {
  for (const userId of userIds) {
    const user = await UsersDB.getUserById(userId)
    if (!user) continue
    await dmUser(userId, { kind: 'drawsFull', count: user.maxDraws }, say => ({
      content: fill(say.t.girar.alert.full, { max: say.num(user.maxDraws) }),
      buttons: [drawButton(say), alertButton(say, 'off')],
      sound: true,
    }))
  }
}
