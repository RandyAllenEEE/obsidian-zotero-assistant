import type { Vault } from 'obsidian';

// Reimporting a Zotero annotation must reuse its key. The host's available-path
// method allocates another filename on each import, so isolate this preference.
export function captureAttachmentFolder(vault: Vault, destination = ''): string | null {
  try {
    const api = vault as Vault & { getConfig?: (key: string) => unknown };
    const preference = api.getConfig?.('attachmentFolderPath');
    if (typeof preference !== 'string') return null;
    const relative = preference === '.' || preference.startsWith('./');
    const folder = relative ? destination + '/' + preference.slice(2) : preference;
    const parts = folder.split('/').filter(Boolean);
    if (parts.some(p => p === '..' || p === '.' || /[\\:\0]/.test(p))) return null;
    return parts.join('/');
  } catch {
    return null;
  }
}

export async function annotationPath(vault: Vault, folder: string | null, key: string, ext: string) {
  if (folder === null || !/^[\w-]+$/.test(key) || !/^\w+$/.test(ext)) return null;
  if (!folder) return key + '.' + ext;
  try {
    const target = vault.getFolderByPath(folder) ?? await vault.createFolder(folder);
    if (target?.path !== folder) return null;
    return target.path + '/' + key + '.' + ext;
  } catch {
    return null;
  }
}
