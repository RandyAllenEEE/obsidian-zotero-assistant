import { request } from 'obsidian';
import type { DatabaseWithPort } from '../types';
import i18n from '../i18n/config';
import { defaultHeaders, getPort } from './helpers';
import { ZQueue } from './queue';

export function origin(database: DatabaseWithPort) {
  const port = Number(getPort(database.database, database.port));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid Zotero port');
  return 'http://127.0.0.1:' + port;
}

// Obsidian request() does not expose a cancellation handle. Only the winner
// of the race can be consumed. Never retry a picker on a transport timeout.
export async function deadline<T>(pending: Promise<T>, ms = 30000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error(i18n.t('notices.timeout'))), ms);
  });
  try {
    return await Promise.race([pending, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export function localRead(database: DatabaseWithPort, path: string) {
  return ZQueue.run(() =>
    deadline(
      request({
        method: 'GET',
        url: origin(database) + path,
        headers: { 'Zotero-API-Version': '3' },
      })
    )
  );
}

export async function rpc(database: DatabaseWithPort, method: string, params: unknown[]) {
  const response = await ZQueue.run(() =>
    deadline(
      request({
        method: 'POST',
        url: origin(database) + '/better-bibtex/json-rpc',
        headers: defaultHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', method, params }),
      })
    )
  );
  const parsed = JSON.parse(response);
  if (parsed?.error || parsed?.result == null) {
    throw Error(parsed?.error?.message || i18n.t('notices.unavailable'));
  }
  return parsed.result;
}
