import { Command, Subcommand, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { SettingsDB } from '@girae/database/settings'
import { VanitiesDB } from '@girae/database/vanities'
import { DEFAULT_AVATAR_URL } from '@girae/database/constants'
import type { IncomingCommand } from '@girae/common/commands/types'
import { generateProfileImage } from '@girae/common/ditto'
import { refreshAvatar } from '@girae/common/avatarRefresh'
import { buildProfileData } from '@girae/common/profileData'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { cardLabel } from '../../services/labels'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { tg } from '../../services/botInfo'
import { buildProfileMusic, prepareProfileCover } from '../../services/discoteca/profileMusic'
import { togglePrivacyMode } from '../../services/users/privacyToggle'
import { commandText, subText } from '../../services/commandText'

export default class ProfileCommand extends Command {
  static override info = {
    name: 'profile',
    ...commandText('profile'),
    aliases: ['perfil', 'pf', 'pfp', 'ppc'],
    discordEntrypointName: 'view',
  }

  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION, nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { target?: string }) {
    const { t, num, pick } = repliesIn(ctx.locale)
    const texts = t.profile
    const targetTelegramId = args.target ?? ctx.message.author.id

    const profileRow = await UsersDB.getUserProfileByPlatformAccount(ctx.message.platform, targetTelegramId)
    const user = profileRow?.users
    const profile = profileRow?.user_profiles
    if (!user || !profile) {
      await reply(ctx, texts.notFound)
      return
    }

    if (targetTelegramId !== ctx.message.author.id) {
      const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
      if (!viewer) return
      if (!UsersDB.isViewable(viewer.id, user)) {
        await reply(ctx, texts.private)
        return
      }
    }

    const favoriteCard = user.favoriteCardId ? await CardsDB.getCardWithDetails(user.favoriteCardId) : null

    const refreshedUser = ctx.message.platform === 'telegram' ? await refreshAvatar(tg, targetTelegramId, user.displayName) : null
    const avatarUrl = refreshedUser?.avatarUrl || user.avatarUrl || DEFAULT_AVATAR_URL

    const { favoriteDiscotecaSingleId: songId, favoriteDiscotecaAlbumId: albumId } = profile
    const [profileData, music, song, album, showPrestige] = await Promise.all([
      buildProfileData(ctx.message.platform, targetTelegramId, { avatarURL: avatarUrl }),
      buildProfileMusic(profile, ctx.message.platform),
      songId ? DiscotecaDB.getEntryWithDetails(songId) : undefined,
      albumId ? DiscotecaDB.getEntryWithDetails(albumId) : undefined,
      SettingsDB.isPrestigeEnabled(),
    ])
    const image = profileData ? await generateProfileImage({ ...profileData, music }, { still: ctx.message.platform !== 'telegram' }) : null

    const cardsCount = profileData?.totalCards ?? 0
    const drawsLeft = user.maxDraws - user.usedDraws
    const byArtist = (text: typeof texts.song | typeof texts.album, e: { name: string; artistName: string }) =>
      fill(text, { name: escapeMarkdown(e.name), artist: escapeMarkdown(e.artistName) })

    const caption = [
      `🖼 \`${user.id}\`. **${escapeMarkdown(user.displayName)}**`,
      [
        fill(pick(texts.reputation, profile.reputation), { count: num(profile.reputation) }),
        fill(pick(texts.cards, cardsCount), { count: num(cardsCount) }),
        fill(pick(texts.coins, user.coins), { count: num(user.coins) }),
        fill(pick(texts.draws, drawsLeft), { count: num(drawsLeft) }),
        showPrestige && fill(texts.prestige, { count: num(user.prestige) }),
      ].filter(Boolean).join('\n'),
      favoriteCard && `${cardLabel({ ...favoriteCard, rarityEmoji: profileData?.favoriteCardEmoji ?? favoriteCard.rarityEmoji })}\n${favoriteCard.categoryEmoji ?? ''} _${escapeMarkdown(favoriteCard.subcategoryName ?? '')}_`,
      [song && byArtist(texts.song, song), album && byArtist(texts.album, album)].filter(Boolean).join('\n'),
      texts.editHint,
    ].filter(Boolean).join('\n\n')

    await reply(ctx, {
      content: caption,
      photoUrl: image?.url ?? avatarUrl,
      isVideo: !!music?.audioURL && !!image?.url.endsWith('.mp4'),
    })
  }

  @Subcommand({ name: 'edit', description: subText('profile', 'edit'), aliases: ['editar'] })
  static async showEditHelp(ctx: IncomingCommand) {
    await reply(ctx, repliesIn(ctx.locale).t.profile.howToEdit)
  }

  @Subcommand({ name: 'emo', description: subText('profile', 'emo'), aliases: ['emoji', 'emojis'] })
  @CommandArgument([{ name: 'enabled', type: CommandArgumentType.BOOLEAN }])
  static async toggleEmojis(ctx: IncomingCommand, args: { enabled: boolean }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    await UsersDB.updateUserProfile(user.id, { hideProfileEmojis: !args.enabled })
    const texts = repliesIn(ctx.locale).t.profile
    await reply(ctx, args.enabled ? texts.emojisOn : texts.emojisOff)
  }

  @Subcommand({ name: 'album', description: subText('profile', 'album'), aliases: ['álbum'] })
  @CommandArgument([{ name: 'enabled', type: CommandArgumentType.BOOLEAN }])
  static async toggleAlbumCover(ctx: IncomingCommand, args: { enabled: boolean }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const profile = await UsersDB.updateUserProfile(user.id, { replaceStickerWithCover: args.enabled })
    void prepareProfileCover(ctx.message.platform, ctx.message.author.id)

    const texts = repliesIn(ctx.locale).t.profile
    const hint = args.enabled && !profile?.favoriteDiscotecaAlbumId ? `\n${texts.noFavoriteAlbum}` : ''
    await reply(ctx, `${args.enabled ? texts.coverOn : texts.coverOff}${hint}`)
  }

  @Subcommand({ name: 'design', description: subText('profile', 'design'), aliases: ['visual', 'visuais', 'designs'] })
  static async design(ctx: IncomingCommand) {
    const row = await UsersDB.getUserProfileByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!row) return

    const texts = repliesIn(ctx.locale).t.profile.design
    const worn = row.user_profiles.equipedProfileId ?? 0
    const designs = [{ id: 0, title: texts.standard }, ...await VanitiesDB.listOwnedDesigns(row.users.id)]
    await reply(ctx, {
      content: `${texts.ask}\n\n${texts.more}`,
      buttonRows: designs.map(d => [{ text: `${d.id === worn ? '✅ ' : ''}${d.title}`, quickView: { handler: 'equip', arg: `profile:${d.id}` } }]),
    })
  }

  @Subcommand({ name: 'privacidade', description: subText('profile', 'privacidade'), aliases: ['privacy'] })
  static async togglePrivacy(ctx: IncomingCommand) {
    await togglePrivacyMode(ctx)
  }
}
