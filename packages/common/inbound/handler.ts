import type { Message, IncomingCommand } from "../commands/types";
import { commandQueue, resumeQueue, rawClient } from "../queue"

export const processCommand = async (msg: Message) => {
  if (!msg.content.startsWith("/")) {
    await processPendingTextInput(msg);
    return;
  }

  const [, name, rest] = msg.content.match(/^\/(\S+)\s*([\s\S]*)$/) ?? [];
  if (!name) return

  const cmd: IncomingCommand = {
    name: name.toLowerCase(),
    args: rest ? rest.split(" ") : [],
    message: msg,
    workflowIDToBeAssigned: Bun.randomUUIDv7()
  };

  await commandQueue.add('executeCommand', cmd);
};

const pendingTextKey = (chatId: string, authorId: string) => `pendingText:${chatId}:${authorId}`;

// whether a workflow is waiting for this user to type something in this chat
export const hasPendingText = async (chatId: string, authorId: string) => await rawClient.exists(pendingTextKey(chatId, authorId)) > 0;

const processPendingTextInput = async (msg: Message) => {
  const key = pendingTextKey(msg.chat.id, msg.author.id);
  const raw = await rawClient.getDel(key);
  if (!raw) return;

  const { workflowID, eventName } = JSON.parse(raw);

  await resumeQueue.add('resume', {
    workflowID,
    eventName,
    value: msg.content,
    messageId: msg.id,
    clickerUserId: msg.author.id,
  });
};
