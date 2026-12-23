import { DBOS } from "@girae/common/dbos";
import { findCommand } from "../loaders/commands";
import type { IncomingCommand } from "@girae/common/commands/types";
import type { CommandArgumentSpec } from "@girae/common/commands";
import { info, error } from "@girae/common/logger";
import { passesGuards } from "./guards";
import { UsersDB } from "@girae/database/users";
import { resolveCommandArguments } from "./commandArguments";
import { hasJoinedSupportChannel } from "./supportChannel";
import { reply } from "@girae/common/dbos/messaging";
import { repliesIn } from "@girae/common/replies";
import { toLocale } from "@girae/i18n";
import { usageIn } from "./commandText";

async function reportFailure(cmd: IncomingCommand, err: any) {
  error('commandeer', `Error executing command ${cmd.name}: ` + err.stack);
  // what broke may be the reply itself, and that must not hide the first error
  await reply(cmd, repliesIn(cmd.locale).t.common.error).catch(() => {});
}

async function runCommand(
  targetClass: any,
  methodName: string,
  useWorkflow: boolean,
  cmdCtx: IncomingCommand
) {
  const specs: CommandArgumentSpec[] | undefined = targetClass.commandArguments?.[methodName];
  const invokeArgs: unknown[] = [cmdCtx];

  if (specs) {
    const resolved = await resolveCommandArguments(specs, cmdCtx, usageIn(targetClass.info, cmdCtx.locale));
    if (!resolved) return; // resolveCommandArguments already replied with the usage/error message
    invokeArgs.push(resolved);
  }

  if (useWorkflow) {
    const handle = await (DBOS.startWorkflow(targetClass, {
      workflowID: cmdCtx.workflowIDToBeAssigned,
    }) as any)[methodName](...invokeArgs);
    // it can wait minutes for a button, so the job ends now and only a failure is listened for
    handle.getResult().catch((err: any) => reportFailure(cmdCtx, err));
  } else {
    await targetClass[methodName](...invokeArgs);
  }
}

export async function executeCommand(incoming: IncomingCommand) {
  const command = findCommand(incoming.name);

  if (!command) {
    info('commandeer', `Got a command I can't handle: ${incoming.name}`);
    return;
  }

  const { platform, author } = incoming.message;
  const user = await UsersDB.ensureUser({
    platform,
    platformId: author.id,
    displayName: author.name,
    avatarUrl: author.avatarUrl,
    language: author.language,
  });
  // a button's click doesn't say the language, so only that case asks the database again
  const language = user?.language ?? author.language;
  const cmd = { ...incoming, locale: language ? toLocale(language) : await UsersDB.getLocale(platform, author.id) };
  const { t } = repliesIn(cmd.locale);

  if (cmd.name !== 'start' && user?.isBanned) {
    await reply(cmd, user.banMessage || t.common.banned);
    return;
  }

  if (cmd.message.platform === 'telegram' && cmd.name !== 'start' && user) {
    if (!(await hasJoinedSupportChannel(user, cmd.message.author.id))) {
      await reply(cmd, t.common.joinChannel);
      return;
    }
  }

  if (!(await passesGuards(command.guards, cmd))) {
    return;
  }

  try {
    const subcommands = (command.module as any).subcommands;
    const firstArg = cmd.args[0];

    if (subcommands && firstArg && Object.hasOwn(subcommands, firstArg)) {
      const subcmd = subcommands[firstArg];
      const args = [...cmd.args];
      args.shift();
      const subCtx = { ...cmd, args };

      await runCommand(command.module, subcmd.methodName, !!subcmd.isWorkflow, subCtx);
    } else {
      // Fall back to main execute
      await runCommand(command.module, 'execute', !!command.module.info.useWorkflow, cmd);
    }
  } catch (err: any) {
    await reportFailure(cmd, err);
    throw err;
  }
}

