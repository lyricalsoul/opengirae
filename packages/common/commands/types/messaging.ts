import type { Locale } from '@girae/i18n'

export type Platform = 'telegram' | 'discord' | 'web' | 'none';

export interface MessageAuthor {
  id: string;
  name: string;
  avatarUrl: string;
  language?: string;
}

export interface MessageChat {
  id: string;
  title: string;
  // Telegram forum topic id, when the message was posted inside one.
  threadId?: string;
  // discord server, missing in DMs
  guildId?: string;
}

export interface Message {
  id: string;
  author: MessageAuthor;
  chat: MessageChat;
  content: string;
  // content with the bold, italic, strikethrough and code typed in Telegram back as markdown, when there is any
  formatted?: string;
  replyTo?: Message;
  timestamp: Date;
  platform: Platform;
  photoUrl?: string;
  isAnimatedPhoto?: boolean;
  isVideo?: boolean;
  fileSizeBytes?: number;
  interactionToken?: string;
}

// Discord-only button color
export type ButtonColor = 'primary' | 'secondary' | 'success' | 'danger';

export interface InlineOption {
  title: string;
  data: any;
  color?: ButtonColor;
}

export interface InlineReplyOptions {
  content: string;
  eventName: string;
  options: InlineOption[];
  restricted: 'author' | 'none';
  authorIds?: string[];
  editMessageId?: string;
  photoUrl?: string;
  rows?: number[];
  multiUse?: boolean;
}

export interface StoredStep {
  options: Array<{ id: string; data: any }>;
  authorIds: string[];
  restricted: 'author' | 'none';
  multiUse: boolean;
}

export interface PendingResponse {
  method: 'sendMessage' | 'sendPhoto' | 'sendAnimation' | 'sendVideo' | 'sendAudio' | 'editMessageMedia' | 'editMessageCaption' | 'editMessageText' | 'deleteMessage' | 'answerCallbackQuery';
  content?: string;
  photoUrl?: string;
  isVideo?: boolean;
  audioUrl?: string;
  audioFileId?: string;
  audio?: { entryId: number; performer?: string; title?: string; thumbnailUrl?: string };
  replyToMessageId?: string;
  messageId?: string;
  callbackQueryId?: string;
  chatId: string;
  // Discord only: chatId is a person's, so their DM has to be opened first.
  chatIsUser?: boolean;
  // forum topic for a new message; irrelevant when editing/deleting an existing one.
  threadId?: string;
  // plays the notification sound: text messages are silent without it.
  sound?: boolean;
  platform: Platform;
  buttons?: Array<Array<{ text: string; callbackData?: string; url?: string; color?: ButtonColor }>>;
  interactionToken?: string;
  // Discord only: the author's favoriteColor, used as the embed's accent color.
  embedColor?: string;
}

export interface IncomingCommand {
  name: string
  args: string[]
  message: Message
  workflowIDToBeAssigned: string
  // set when the command starts, for repliesIn(ctx.locale). it is the author's: a message to someone else needs repliesFor
  locale?: Locale
}
