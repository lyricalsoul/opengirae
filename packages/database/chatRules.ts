// pure, so the site can use it too. live.say, in the migration that made the chat, has the same numbers, and chat/say.test.ts compares them
export const MAX_CHAT_TEXT = 400;
export const MAX_CHAT_CARDS = 5; // offered, and as many wanted
export const NEW_PEOPLE_PER_DAY = 5;
export const MESSAGES_BEFORE_ANSWER = 3;
export const CHAT_DAYS = 90;

export const CHAT_FROM = ['everyone', 'traded', 'nobody'] as const;
export type ChatFrom = (typeof CHAT_FROM)[number];

// why a message didn't go. `slow` comes from the live service, the rest from live.say
export type ChatRefusal = 'slow' | 'silenced' | 'closed' | 'text' | 'link' | 'cards' | 'waiting' | 'limit';
