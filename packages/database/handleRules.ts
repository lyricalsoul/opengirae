// the @ a player picks for girae.io/@name. no db imports, so the site can check it too
export const HANDLE_LENGTH = { min: 3, max: 20 };
export const HANDLE_DAYS = 30;

// what someone could use to pass as staff, and what may be needed later
const RESERVED = new Set([
  'girae', 'giraebot', 'bot', 'admin', 'admins', 'administrador', 'administradora', 'adm', 'staff', 'equipe', 'mod', 'mods', 'moderador', 'moderadora', 'moderacao', 'moderator', 'dono', 'dona', 'owner',
  'oficial', 'official', 'suporte', 'support', 'ajuda', 'help', 'seguranca', 'security', 'contato', 'contact', 'system', 'sistema', 'root', 'api', 'app', 'www', 'beta', 'privacy', 'privacidade', 'guia', 'commands',
  'everyone', 'here', 'todos', 'all', 'null', 'undefined', 'me', 'eu', 'canalgirae', 'grupogirae',
]);

// with or without the @, in any case
export const cleanHandle = (text: string) => text.trim().replace(/^@/, '').toLowerCase();

// names close to one that is taken, the best first. some may be taken too
export const similarHandles = (handle: string, year = new Date().getFullYear() % 100): string[] =>
  [handle.slice(-1), '_1', String(year).padStart(2, '0'), '_', '_2', '_3', `_${year}`, '_7', '_99']
    .map(end => handle.slice(0, HANDLE_LENGTH.max - end.length) + end).filter((h, i, all) => h !== handle && all.indexOf(h) === i && !handleProblem(h));

export function handleProblem(handle: string): 'length' | 'letters' | 'reserved' | undefined {
  if (handle.length < HANDLE_LENGTH.min || handle.length > HANDLE_LENGTH.max) return 'length';
  // the same as the check in the database. only these, or two names could look the same
  if (!/^[a-z0-9_]+$/.test(handle)) return 'letters';
  // girae_oficial and _admin_ are the same try
  const bare = handle.replaceAll('_', '');
  if (!bare || RESERVED.has(bare) || bare.includes('girae')) return 'reserved';
}
