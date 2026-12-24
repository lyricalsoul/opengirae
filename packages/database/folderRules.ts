// limits of a player's pastas, with no db imports, so the mini app can use them too
export const MAX_FOLDERS = 20;
export const MAX_FOLDER_ITEMS = 100;
export const MAX_FOLDER_NAME = 40;
export const MAX_FOLDER_TEXT = 200;

// what comes after /pasta, in the words players may use for it
export const FOLDER_ACTIONS = {
  create: ['criar', 'create', 'nova', 'new'],
  add: ['add', 'adicionar'],
  remove: ['tirar', 'remover', 'remove'],
  text: ['texto', 'text'],
  delete: ['apagar', 'delete'],
} as const;
export type FolderAction = keyof typeof FOLDER_ACTIONS;

export const folderAction = (word: string) =>
  (Object.keys(FOLDER_ACTIONS) as FolderAction[]).find(action => (FOLDER_ACTIONS[action] as readonly string[]).includes(word.toLowerCase()));

export const cleanFolderName = (name: string) => name.trim().replace(/\s+/g, ' ');

// a name that is only digits would be read as an id, and one that starts with an action as that action
export function folderNameProblem(name: string): 'length' | 'reserved' | undefined {
  if (name.length === 0 || name.length > MAX_FOLDER_NAME) return 'length';
  if (/^[\d ]+$/.test(name) || folderAction(name.split(' ')[0]!)) return 'reserved';
}
