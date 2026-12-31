import { z } from 'zod';
import { NotificationsDB } from '@girae/database/notifications';
import { PrestigeDB } from '@girae/database/prestige';
import { SettingsDB } from '@girae/database/settings';
import { UsersDB } from '@girae/database/users';
import { askCommandeer } from '@girae/common/queue/site';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { idInput } from './shelf';

export const telegramNoticesRouter = t.router({
	markRead: playerProcedure.input(idInput).mutation(({ ctx, input }) => NotificationsDB.markRead(ctx.player.user.id, input.id)),

	clear: playerProcedure.input(idInput).mutation(({ ctx, input }) => NotificationsDB.clear(ctx.player.user.id, input.id)),

	// the same switches as /avisargiros and /avisarloja
	setAlerts: playerProcedure
		.input(z.object({ drawsFull: z.boolean().optional(), wishInStore: z.boolean().optional() }))
		.mutation(async ({ ctx, input }) => {
			const { id } = ctx.player.user;
			if (input.drawsFull !== undefined) await UsersDB.setNotifyDrawsFull(id, input.drawsFull);
			if (input.wishInStore !== undefined) await UsersDB.setNotifyWishInStore(id, input.wishInStore);
		}),

	thank: playerProcedure.input(idInput).mutation(({ ctx, input }) => askCommandeer({ do: 'thank', userId: ctx.player.user.id, noticeId: input.id })),

	// the buttons of /conectar and of an ascension. the notice says what was asked, and it has to be this player's
	answer: playerProcedure.input(idInput.extend({ accept: z.boolean() })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		const notice = (await NotificationsDB.get(userId, input.id))?.notice;
		if (notice?.kind === 'connectAsk') return askCommandeer({ do: 'answer', userId, noticeId: input.id, accept: input.accept });
		if (notice?.kind !== 'ascendAsk' || !(await SettingsDB.isPrestigeEnabled())) return 'gone' as const;
		// commandeer tells whoever asked, within a minute
		if (!input.accept) return (await PrestigeDB.refuse(userId, notice.ascensionId)) ? ('refused' as const) : ('gone' as const);
		return (await PrestigeDB.accept(userId, notice.ascensionId)) ? ('accepted' as const) : ('gone' as const);
	}),
});
