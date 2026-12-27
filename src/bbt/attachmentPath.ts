import { promises as fs } from 'fs';
import { TFile } from 'obsidian';
import path from 'path';
import { fileURLToPath } from 'url';

import type { DatabaseWithPort } from '../types';
import { getZoteroMetadataPath } from './citationLinks';
import { localRead } from './connection';
import { mkMDDir } from './helpers';
import { importPath, message } from './importTarget';
import { Queue } from './queue';

const writes = new Queue(1);
const imageType = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;
const keyPattern = /^[A-Z0-9]{8}$/;

export async function embeddedImage(database: DatabaseWithPort, note: any, key: string) {
  const parent = getZoteroMetadataPath({ uri: note.uri, select: note.select });
  if (!parent || !keyPattern.test(key)) throw Error(message('missingImage'));
  const slash = parent.lastIndexOf('/');
  const noteKey = parent.slice(slash + 1);
  const endpoint = parent.slice(0, slash + 1) + key;
  const item = JSON.parse(await localRead(database, endpoint));
  const data = item?.data;
  if (
    (item.key ?? data?.key) !== key ||
    data?.itemType !== 'attachment' ||
    data.linkMode !== 'embedded_image' ||
    data.parentItem !== noteKey ||
    !/^image\/(png|jpe?g|gif|webp|bmp|avif)$/i.test(data.contentType)
  ) {
    throw Error(message('missingImage'));
  }
  const url = new URL((await localRead(database, endpoint + '/file/view/url')).trim());
  if (url.protocol !== 'file:' || url.host || !imageType.test(url.pathname)) {
    throw Error(message('missingImage'));
  }
  return fileURLToPath(url.href);
}

// A public FileManager call resolves the user's folder even when it is
// relative to a specific note. Discard its numeric suffix on a re-import.
export async function attachmentFolder(source: string, name: string) {
  const allocated = await app.fileManager.getAvailablePathForAttachment(name, source);
  const index = allocated.lastIndexOf('/');
  return index < 0 ? '' : importPath(allocated.slice(0, index));
}

// Hold files for one import target until the note and all sources are
// checked. Never replace an existing image, even if a second import races.
export class ImagePlan {
  private files = new Map<string, Buffer>();
  private known = new Map<string, string>();
  missing = false;

  constructor(private source: string, private signal?: AbortSignal) {}

  private async existing(dest: string) {
    if (this.files.has(dest)) return this.files.get(dest);
    const file = app.vault.getFileByPath(dest);
    return file ? Buffer.from(await app.vault.readBinary(file)) : null;
  }

  async add(input: string, name: string, identity: string, folder?: string) {
    if (!input || !name || !imageType.test(input) || !imageType.test(name) || /[\\/:\0]/.test(name)) {
      throw Error(message('missingImage'));
    }
    const id = identity.replace(/[^\w-]/g, '-');
    const cache = [folder, id, input].join('\0');
    if (this.known.has(cache)) return this.known.get(cache);
    const data = await fs.readFile(input);
    if (!data.length || this.signal?.aborted) throw Error(message('missingImage'));
    const dir = folder ?? (await attachmentFolder(this.source, name));
    const { name: base, ext } = path.posix.parse(name);
    for (const choice of [name, base + '-' + id + ext]) {
      const dest = importPath(dir ? dir + '/' + choice : choice);
      const old = await this.existing(dest);
      if (old && !old.equals(data)) continue;
      this.files.set(dest, data);
      this.known.set(cache, dest);
      return dest;
    }
    throw Error(message('conflict'));
  }

  async commit<T>(write: () => Promise<T>, valid: () => boolean) {
    return writes.run(async () => {
      const created: TFile[] = [];
      const check = () => {
        if (this.signal?.aborted || !valid()) throw Error(message('conflict'));
      };
      try {
        check();
        for (const [dest, data] of this.files) {
          const file = app.vault.getFileByPath(dest);
          if (file) {
            if (!data.equals(Buffer.from(await app.vault.readBinary(file))))
              throw Error(message('conflict'));
            continue;
          }
          await mkMDDir(dest);
          check();
          created.push(await app.vault.createBinary(dest, Uint8Array.from(data).buffer));
        }
        check();
        return await write();
      } catch (error) {
        for (const file of created) {
          try {
            const original = this.files.get(file.path);
            if (
              original &&
              app.vault.getFileByPath(file.path) === file &&
              original.equals(Buffer.from(await app.vault.readBinary(file)))
            ) {
              await app.vault.delete(file);
            }
          } catch (cleanup) {
            console.warn('Unable to remove uncommitted image', cleanup);
          }
        }
        throw error;
      }
    });
  }
}
