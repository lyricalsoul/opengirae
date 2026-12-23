import { Command, Subcommand, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { DEFAULT_AVATAR_URL } from '@girae/database/constants'
import type { IncomingCommand } from '@girae/common/commands/types'
import { generateProfileImage } from '@girae/common/ditto'
import { refreshAvatar } from '@girae/common/avatarRefresh'
import { buildProfileData } from '@girae/common/profileData'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { tg } from '../../services/botInfo'
import { buildProfileMusic, prepareProfileCover } from '../../services/discoteca/profileMusic'
import { togglePrivacyMode } from '../../services/users/privacyToggle'

export default class ProfileCommand extends Command {
  static override info = {
    name: 'profile',
    description: 'Mostra o seu perfil ou o de outra pessoa',
    usage: '/profile [@usuário]',
    aliases: ['perfil', 'pf', 'pfp', 'ppc'],
    discordEntrypointName: 'view',
  }

  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION, nullable: true, description: 'Usuário para ver o perfil' }])
  static override async execute(ctx: IncomingCommand, args: { target?: string }) {
    const targetTelegramId = args.target ?? ctx.message.author.id

    const profileRow = await UsersDB.getUserProfileByPlatformAccount(ctx.message.platform, targetTelegramId)
    const user = profileRow?.users
    const profile = profileRow?.user_profiles
    if (!user || !profile) {
      await reply(ctx, 'Não encontrei o perfil desse usuário. 😔\nEle já usou a bot?')
      return
    }

    if (targetTelegramId !== ctx.message.author.id) {
      const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
      if (!viewer) return
      if (!UsersDB.isViewable(viewer.id, user)) {
        await reply(ctx, 'Esse usuário ativou o modo privado e não é possível ver o perfil dele. 🔒')
        return
      }
    }

    const favoriteCard = user.favoriteCardId ? await CardsDB.getCardWithDetails(user.favoriteCardId) : null

    const refreshedUser = ctx.message.platform === 'telegram' ? await refreshAvatar(tg, targetTelegramId, user.displayName) : null
    const avatarUrl = refreshedUser?.avatarUrl || user.avatarUrl || DEFAULT_AVATAR_URL

    const { favoriteDiscotecaSingleId: songId, favoriteDiscotecaAlbumId: albumId } = profile
    const [profileData, music, song, album] = await Promise.all([
      buildProfileData(ctx.message.platform, targetTelegramId, { avatarURL: avatarUrl }),
      buildProfileMusic(profile, ctx.message.platform),
      songId ? DiscotecaDB.getEntryWithDetails(songId) : undefined,
      albumId ? DiscotecaDB.getEntryWithDetails(albumId) : undefined,
    ])
    const image = profileData ? await generateProfileImage({ ...profileData, music }) : null

    const favCardText = favoriteCard
      ? `\n\n${profileData?.favoriteCardEmoji ?? favoriteCard.rarityEmoji} \`${favoriteCard.id}\`. **${escapeMarkdown(favoriteCard.name)}**\n${favoriteCard.categoryEmoji ?? ''} _${escapeMarkdown(favoriteCard.subcategoryName ?? '')}_`
      : ''

    const musicLines = [
      song && `🎵 **Tocando** - **${escapeMarkdown(song.name)}** por **${escapeMarkdown(song.artistName)}**`,
      album && `💿 **Álbum favorito** - **${escapeMarkdown(album.name)}** por **${escapeMarkdown(album.artistName)}**`,
    ].filter(Boolean)
    const musicText = musicLines.length ? `\n\n${musicLines.join('\n')}` : ''

    const drawsLeft = user.maxDraws - user.usedDraws
    const cardsCount = profileData?.totalCards ?? 0

    const caption = `🖼 \`${user.id}\`. **${escapeMarkdown(user.displayName)}**

🌠 **Reputação** - _${profile.reputation} ponto${profile.reputation === 1 ? '' : 's'}_
🃏 **Cartas** - _${cardsCount} ${cardsCount === 1 ? 'colecionável' : 'colecionáveis'}_
💸 **Moedas** - _${user.coins} moeda${user.coins === 1 ? '' : 's'}_
🎲 **Giros** - _${drawsLeft} giro${drawsLeft === 1 ? '' : 's'} sobrando_${favCardText}${musicText}

*quer editar seu perfil? use \`/profile edit\` para informações*
`

    await reply(ctx, {
      content: caption,
      photoUrl: image?.url ?? avatarUrl,
      isVideo: !!music?.audioURL && !!image?.url.endsWith('.mp4'),
    })
  }

  @Subcommand({ name: 'edit', description: 'Mostra como editar seu perfil', aliases: ['editar'] })
  static async showEditHelp(ctx: IncomingCommand) {
    await reply(ctx, `🖼 **Como editar o perfil?**

/bio - define sua biografia (exemplo: \`/bio eu amo a ningning\`)
/favcolor - define a cor que aparece no seu perfil (exemplo: \`/favcolor #ff0000\`)
/profile emoji off - esconde os emojis do seu perfil
/profile emoji on - reativa os emojis do seu perfil
/favalbum e /favsingle - definem o álbum e a música que aparecem no seu perfil
/profile album on - mostra a capa do álbum favorito no lugar do sticker
/profile album off - volta a mostrar o sticker
/fav - define sua carta favorita (exemplo: \`/fav Karol Conká\`)
/wish - mostra ou edita sua lista de desejos (exemplo: \`/wish Karol Conká\`)
/compare @usuário - compara sua lista de desejos com a de outra pessoa
/troco - marca um card como trocável (exemplo: \`/troco Karol Conká\`)
/naotroco - marca um card como não trocável (exemplo: \`/naotroco Karol Conká\`)
/autotroca - alterna se cards novos são trocáveis por padrão
/privacy - ativa ou desativa o modo privado (esconde seu perfil, cards e lista de desejos)
`)
  }

  @Subcommand({ name: 'emo', description: 'Ativa ou desativa os emojis do seu perfil', aliases: ['emoji', 'emojis'] })
  @CommandArgument([{ name: 'enabled', type: CommandArgumentType.BOOLEAN, description: 'Ativar ou desativar' }])
  static async toggleEmojis(ctx: IncomingCommand, args: { enabled: boolean }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const hide = !args.enabled
    await UsersDB.updateUserProfile(user.id, { hideProfileEmojis: hide })
    await reply(ctx, hide ? 'Emojis escondidos com sucesso! 🎨' : 'Emojis ativados com sucesso! 🎨')
  }

  @Subcommand({ name: 'album', description: 'Mostra a capa do seu álbum favorito no lugar do sticker', aliases: ['álbum'] })
  @CommandArgument([{ name: 'enabled', type: CommandArgumentType.BOOLEAN, description: 'Ativar ou desativar' }])
  static async toggleAlbumCover(ctx: IncomingCommand, args: { enabled: boolean }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const profile = await UsersDB.updateUserProfile(user.id, { replaceStickerWithCover: args.enabled })
    void prepareProfileCover(ctx.message.platform, ctx.message.author.id)

    if (!args.enabled) {
      await reply(ctx, 'Prontinho! Seu sticker voltou a aparecer no perfil. 🎨')
      return
    }
    const hint = profile?.favoriteDiscotecaAlbumId ? '' : '\nVocê ainda não tem um álbum favorito. Escolha um com `/favalbum`!'
    await reply(ctx, `Prontinho! A capa do seu álbum favorito agora aparece no lugar do sticker. 💿\nPara voltar atrás, use \`/profile album off\`.${hint}`)
  }

  @Subcommand({ name: 'privacidade', description: 'Ativa ou desativa o modo privado', aliases: ['privacy'] })
  static async togglePrivacy(ctx: IncomingCommand) {
    await togglePrivacyMode(ctx)
  }
}
