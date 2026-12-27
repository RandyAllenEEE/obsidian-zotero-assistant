import { Notice, htmlToMarkdown, moment, request } from 'obsidian';

import { padNumber } from '../helpers';
import i18n from '../i18n/config';
import { CiteKeyExport, DatabaseWithPort } from '../types';
import { LoadingModal } from './LoadingModal';
import { CiteKey, getCiteKeyFromAny, isZoteroRunning } from './cayw';
import { deadline, origin, rpc } from './connection';
import { defaultHeaders } from './helpers';
import { ZQueue } from './queue';

const translatorId = 'f4b52ab0-f878-4556-85a0-c7aeedd09dfc';
const itemTranslator = '36a3b0b5-bad0-4a04-b79b-441c7cef77db';

async function withNotice<T>(job: () => Promise<T>, silent = false): Promise<T | null> {
  const modal = silent ? null : new LoadingModal(app, 'Fetching data from Zotero...');
  modal?.open();
  try {
    return await job();
  } catch (error) {
    if (!silent) new Notice(i18n.t('notices.unavailable') + ' ' + error.message, 8000);
    return null;
  } finally {
    modal?.close();
  }
}

function list(value: unknown): any[] {
  if (!Array.isArray(value)) throw Error(i18n.t('notices.unavailable'));
  return value;
}

function unpack(value: any) {
  const payload = Array.isArray(value) ? value[2] : value;
  return typeof payload === 'string' ? JSON.parse(payload) : payload;
}

export function getCollectionFromCiteKey(citeKey: CiteKey, database: DatabaseWithPort) {
  return withNotice(async () => {
    const data = await rpc(database, 'item.collections', [[citeKey.key], true, citeKey.library]);
    return list(data[citeKey.key] ?? []).map((c) => {
      const names = [c.name];
      for (let p = c.parentCollection; p; p = p.parentCollection) names.unshift(p.name);
      return { key: c.key, name: c.name, fullPath: names.join('/') };
    });
  });
}

export function getAttachmentsFromCiteKey(citeKey: CiteKey, database: DatabaseWithPort) {
  return withNotice(async () =>
    list(await rpc(database, 'item.attachments', [citeKey.key, citeKey.library]))
  );
}

// A note only has a citekey. Recheck it against the current database on
// every update instead of remembering the first hit across libraries.
export async function getLibForCiteKey(key: string, database: DatabaseWithPort) {
  const matches = (await execSearch(key, database))?.filter(
    (row) => getCiteKeyFromAny(row)?.key === key
  );
  if (!matches?.length) return null;
  const libs = (await getUserGroups(database))?.filter((group) => group.name === matches[0].library);
  if (matches.length !== 1 || libs?.length !== 1) {
    new Notice(i18n.t('notices.ambiguous'));
    return null;
  }
  return libs[0].id as number;
}

export function getBibFromCiteKey(
  citeKey: CiteKey,
  database: DatabaseWithPort,
  cslStyle?: string,
  format?: string,
  silent?: boolean
) {
  return getBibFromCiteKeys([citeKey], database, cslStyle, format, silent);
}

export async function getBibFromCiteKeys(
  citeKeys: CiteKey[],
  database: DatabaseWithPort,
  cslStyle?: string,
  format?: string,
  silent?: boolean
) {
  if (!citeKeys.length) return null;
  return withNotice(async () => {
    const settings = { contentType: 'html', ...(cslStyle ? { id: cslStyle } : { quickCopy: true }) };
    // A CSL bibliography depends on all entries. Never silently format a
    // selection in the wrong library or restart numbering for each group.
    const lib = citeKeys[0].library;
    if (citeKeys.some((k) => k.library !== lib)) throw Error(i18n.t('notices.ambiguous'));
    const result = await rpc(database, 'item.bibliography', [citeKeys.map((k) => k.key), settings, lib]);
    if (typeof result !== 'string' || !result.trim()) throw Error(i18n.t('notices.unavailable'));
    return format === 'html' ? result : htmlToMarkdown(result);
  }, silent);
}

const identity = (key: CiteKey) => key.library + ':' + key.key;

export async function getItemJSONFromCiteKeys(
  citeKeys: CiteKey[],
  database: DatabaseWithPort
): Promise<any[]> {
  const groups = new Map<number, Set<string>>();
  for (const { key, library } of citeKeys) {
    if (!Number.isInteger(library)) continue;
    if (!groups.has(library)) groups.set(library, new Set());
    groups.get(library).add(key);
  }
  const result = new Map<string, any>();
  for (const [library, keys] of groups) {
    const items = await withNotice(async () =>
      list(unpack(await rpc(database, 'item.export', [[...keys], itemTranslator, library]))?.items)
    );
    for (const item of items ?? []) {
      const key = getCiteKeyFromAny(item);
      if (!key || !keys.has(key.key) || (key.library != null && key.library !== library)) continue;
      item.libraryID = library;
      const id = identity({ key: key.key, library });
      result.set(id, result.has(id) ? null : item);
    }
  }
  const unique = new Map(citeKeys.map((key) => [identity(key), key]));
  const missing = [...unique.keys()].filter((k) => !result.get(k));
  if (missing.length) new Notice(i18n.t('notices.unavailable') + ' ' + missing.join(', '), 8000);
  return [...unique.keys()].map((k) => result.get(k)).filter(Boolean);
}

export async function getItemJSONFromRelations(
  libraryID: number,
  relations: string[],
  database: DatabaseWithPort
) {
  const ids = relations.map((uri) => libraryID + ':' + uri.split('/').pop());
  const matches = await withNotice(() => rpc(database, 'item.citationkey', [ids]));
  const keys = ids.map((id) => matches?.[id] ?? matches?.[id.split(':').pop()]);
  const items = await getItemJSONFromCiteKeys(
    keys.filter(Boolean).map((key) => ({ key, library: libraryID })),
    database
  );
  return relations.map(
    (uri, i) => items.find((item) => getCiteKeyFromAny(item)?.key === keys[i]) ?? { uri }
  );
}

export function getIssueDateFromCiteKey(citeKey: CiteKey, database: DatabaseWithPort) {
  return withNotice(async () => {
    const items = list(
      unpack(await rpc(database, 'item.export', [[citeKey.key], translatorId, citeKey.library]))
    );
    const parts = items[0]?.issued?.['date-parts']?.[0];
    return parts?.length
      ? moment([parts[0], parts[1] || 1, parts[2] || 1].map(padNumber).join('-'), 'YYYY-MM-DD')
      : null;
  });
}

export function execSearch(term: string, database: DatabaseWithPort) {
  return withNotice(async () => list(await rpc(database, 'item.search', [term])));
}

export function getUserGroups(database: DatabaseWithPort) {
  return withNotice(async () => list(await rpc(database, 'user.groups', [])), true);
}

export function getCiteKeyExport(database: DatabaseWithPort, groupId: string, groupName: string) {
  return withNotice(async () => {
    const url =
      origin(database) +
      '/better-bibtex/export/library?/' +
      groupId +
      '/' +
      encodeURIComponent(groupName) +
      '.' +
      translatorId;
    const data = await ZQueue.run(() =>
      deadline(request({ method: 'GET', url, headers: defaultHeaders }), 120000)
    );
    return list(JSON.parse(data))
      .filter((e) => e['citation-key'] && e.title)
      .map((e) => ({
        libraryID: Number(groupId),
        citekey: e['citation-key'],
        title: e.title as string,
      }));
  }, true);
}

let cachedOrigin = '';
let cachedKeys: CiteKeyExport[] = [];
let lastCheck = 0;

export async function getAllCiteKeys(database: DatabaseWithPort, force?: boolean) {
  const server = origin(database);
  if (server !== cachedOrigin) {
    cachedKeys = [];
    cachedOrigin = server;
  }
  if (!force && cachedKeys.length && Date.now() - lastCheck < 1000 * 60) {
    return { citekeys: cachedKeys, fromCache: true };
  }

  if (!(await isZoteroRunning(database, true))) {
    return { citekeys: cachedKeys, fromCache: true };
  }

  const allKeys: CiteKeyExport[] = [];
  const userGroups = await getUserGroups(database);

  if (!userGroups) {
    return { citekeys: cachedKeys, fromCache: true };
  }

  for (const group of userGroups) {
    const keys = await getCiteKeyExport(database, group.id, group.name);

    if (keys) {
      allKeys.push(...keys);
    }
  }

  if (cachedOrigin !== server) return { citekeys: allKeys, fromCache: false };
  cachedKeys = allKeys;
  lastCheck = Date.now();

  return { citekeys: allKeys, fromCache: false };
}
