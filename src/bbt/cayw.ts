import { Notice, request, requestUrl } from 'obsidian';

import { CitationFormat, DatabaseWithPort } from '../types';
import {
  formatCitationMarkdownLink,
  getCitationLinkFallbackNotice,
  getCitationLinkType,
  getZoteroMetadataPath,
  parseCaywCitationResponse,
  resolveCitationLinkTarget,
} from './citationLinks';
import { LoadingModal } from './LoadingModal';
import { defaultHeaders, getPort } from './helpers';
import { getBibFromCiteKeys, getLibForCiteKey } from './jsonRPC';
import { ZQueue } from './queue';
import { deadline, origin } from './connection';
import i18n from '../i18n/config';
import { prepareWindowsPicker } from './windowsPicker';

export function getCiteKeyFromAny(item: any): CiteKey | null {
  const key = item?.citekey || item?.citationKey || item?.['citation-key'];
  if (typeof key !== 'string' || !key.trim()) return null;

  return {
    key: key.trim(),
    library: item.libraryID,
  };
}

async function requestPicker(
  url: string,
  jsonBody?: { format: 'formatted-citation'; style?: string }
): Promise<string> {
  const modal = new LoadingModal(app, 'Awaiting item selection from Zotero...');
  modal.open();
  let stopWatching: () => void;
  try {
    stopWatching = await prepareWindowsPicker(url);
    return await deadline(request({
      method: jsonBody ? 'POST' : 'GET',
      url,
      headers: defaultHeaders,
      ...(jsonBody
        ? { contentType: 'application/json', body: JSON.stringify(jsonBody) }
        : {}),
    }), 10 * 60 * 1000);
  } finally {
    modal.close();
    stopWatching?.();
  }
}

let readyOrigin = '';
let lastCheck = 0;

export async function isZoteroRunning(
  database: DatabaseWithPort,
  silent?: boolean
) {
  if (readyOrigin === origin(database) && Date.now() - lastCheck < 1000 * 30) {
    return true;
  }

  let modal: LoadingModal;
  if (!silent) {
    modal = new LoadingModal(app, 'Fetching data from Zotero...');
    modal.open();
  }
  try {
    const res = await ZQueue.run(() => deadline(request({
      method: 'GET', url: origin(database) + '/better-bibtex/cayw?probe=true', headers: defaultHeaders,
    })));
    readyOrigin = res === 'ready' ? origin(database) : '';
    lastCheck = Date.now();
    return !!readyOrigin;
  } catch {
    if (!silent) new Notice(i18n.t('notices.unavailable'), 10000);
    return false;
  } finally { modal?.close(); }
}

export async function getCAYW(
  format: CitationFormat,
  database: DatabaseWithPort
) {
  if (!(await isZoteroRunning(database))) {
    return null;
  }

  try {
    const citationLinkType = getCitationLinkType(format);

    if (format.format === 'formatted-bibliography') {
      const citeKeys = await getCiteKeys(database);
      return await getBibFromCiteKeys(citeKeys, database, format.cslStyle);
    }

    if (format.format === 'formatted-citation' && citationLinkType !== 'none') {
      const endpoint = `http://127.0.0.1:${getPort(database.database, database.port)}/better-bibtex/cayw`;
      const { raw, linked } = await ZQueue.run(async () => {
        const probe = await deadline(requestUrl({
          method: 'POST',
          url: `${endpoint}?probe=true`,
          headers: defaultHeaders,
          contentType: 'application/json',
          body: '{}',
          throw: false,
        }));
        if (probe.status === 400 && probe.text.trim() === 'Endpoint does not support method') {
          new Notice('This Better BibTeX version cannot add citation links. Inserting a plain citation; update Better BibTeX to enable links.', 10000);
          const params = new URLSearchParams({ format: 'formatted-citation' });
          if (format.cslStyle) params.set('style', format.cslStyle);
          return { raw: await requestPicker(`${endpoint}?${params.toString()}`), linked: false };
        }
        if (probe.status !== 200 || probe.text.trim() !== 'ready') {
          throw new Error('Cannot verify Better BibTeX citation support.');
        }

        // A single response preserves the user's reader context and locators.
        const raw = await requestPicker(endpoint, {
          format: 'formatted-citation',
          style: format.cslStyle || undefined,
        });
        return { raw, linked: true };
      });
      if (!linked) return raw || null;
      const { output: citationRes, items } = parseCaywCitationResponse(raw);

      if (citationRes) {
        let linkResolution = resolveCitationLinkTarget(items, citationLinkType);
        if (
          !linkResolution.target &&
          items.length === 1 &&
          (citationLinkType === 'url' || citationLinkType === 'doi')
        ) {
          const itemPath = getZoteroMetadataPath(items[0]);
          if (itemPath) {
            try {
              const item = JSON.parse(await deadline(request({
                method: 'GET', url: origin(database) + itemPath,
                headers: { 'Zotero-API-Version': '3' },
              })));
              linkResolution = resolveCitationLinkTarget([item], citationLinkType);
            } catch {
              // If the local API is unavailable, keep the formatted citation.
            }
          }
        }

        if (linkResolution.target) {
          return formatCitationMarkdownLink(citationRes, linkResolution.target);
        }

        const notice = getCitationLinkFallbackNotice(linkResolution);
        if (notice) {
          new Notice(notice, 7000);
        }

        return citationRes;
      }
      return null;
    }

    // Legacy/Original Path: Ensure parameters are properly encoded
    const params = new URLSearchParams();

    switch (format.format) {
      case 'formatted-citation':
        params.append('format', 'formatted-citation');
        if (format.cslStyle) {
          params.append('style', format.cslStyle);
        }
        break;
      case 'pandoc':
        params.append('format', 'pandoc');
        if (format.brackets) {
          params.append('brackets', 'true');
        }
        break;
      case 'latex':
        params.append('format', 'latex');
        params.append('command', format.command || 'cite');
        break;
      case 'biblatex':
        params.append('format', 'biblatex');
        params.append('command', format.command || 'autocite');
        break;
    }

    return await ZQueue.run(() => requestPicker(`http://127.0.0.1:${getPort(
      database.database,
      database.port
    )}/better-bibtex/cayw?${params.toString()}`));
  } catch (e) {
    console.error(e);
    new Notice(`Error processing citation: ${e.message}`, 10000);
    return null;
  }
}

export interface CiteKey {
  key: string;
  library: number;
}

export async function getCiteKeys(
  database: DatabaseWithPort
): Promise<CiteKey[]> {
  const items = await getCAYWJSON(database);
  if (!items) return [];
  const keys: CiteKey[] = [];
  for (const item of items) {
    const entry = getCiteKeyFromAny(item);
    if (!entry) continue;
    if (!Number.isInteger(entry.library)) {
      const library = await getLibForCiteKey(entry.key, database);
      if (library == null) continue;
      entry.library = library;
    }
    keys.push(entry);
  }
  if (keys.length !== items.length) new Notice(i18n.t('notices.missingKey'), 8000);
  return keys;
}

export async function getCAYWJSON(database: DatabaseWithPort) {
  if (!(await isZoteroRunning(database))) {
    return null;
  }

  try {
    const res = await ZQueue.run(() => requestPicker(`http://127.0.0.1:${getPort(
      database.database,
      database.port
    )}/better-bibtex/cayw?format=translate&translator=36a3b0b5-bad0-4a04-b79b-441c7cef77db&exportNotes=false`));

    if (res) {
      const items = JSON.parse(res)?.items;
      if (!Array.isArray(items)) throw Error(i18n.t('notices.unavailable'));
      return items;
    } else {
      return null;
    }
  } catch (e) {
    console.error(e);
    new Notice(`Error retrieving cite key: ${e.message}`, 10000);
    return null;
  }
}
