import { request } from 'obsidian';
import { rpc } from '../connection';
import { getItemJSONFromCiteKeys, getLibForCiteKey } from '../jsonRPC';
import { ZQueue } from '../queue';

jest.mock('obsidian', () => ({ request: jest.fn(), Notice: jest.fn() }), { virtual: true });
jest.mock('../../helpers', () => ({}));
jest.mock('../../i18n/config', () => ({ t: (s: string) => s }));
jest.mock('../LoadingModal', () => ({
  LoadingModal: class {
    open() {}
    close() {}
  },
}));
jest.mock('../cayw', () => ({
  getCiteKeyFromAny: (item) => ({ key: item.citekey, library: item.libraryID }),
}));

const db = { database: 'Zotero' } as const;
const query = jest.mocked(request);
const response = (result: unknown) => JSON.stringify({ result });
beforeEach(() => {
  Object.defineProperty(globalThis, 'app', { configurable: true, value: {} });
  query.mockReset();
});
afterEach(() => {
  jest.useRealTimers();
  expect(ZQueue.stat()).toMatchObject({ running: 0, waiting: 0 });
});

it.each(['', 'null', '{}', '{"error":{"message":"oops"}}'])('recovers from %s', async (invalid) => {
  query.mockResolvedValueOnce(invalid).mockResolvedValueOnce(response(['ok']));
  await expect(rpc(db, 'test', [])).rejects.toThrow();
  await expect(rpc(db, 'test', [])).resolves.toEqual(['ok']);
});

it('times out a machine query and ignores a late response', async () => {
  jest.useFakeTimers();
  let finish: (data: string) => void;
  query
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValueOnce(response('new'));
  const pending = expect(rpc(db, 'test', [])).rejects.toThrow();
  const next = rpc(db, 'test', []);
  await jest.advanceTimersByTimeAsync(30001);
  await pending;
  expect(await next).toBe('new');
  finish(response('old'));
});

it('joins per-library results by identity and restores picker order', async () => {
  const a = { citekey: 'A', libraryID: 1 };
  const b = { citekey: 'A', libraryID: 2 };
  const c = { citekey: 'C', libraryID: 1 };
  query
    .mockResolvedValueOnce(response(JSON.stringify({ items: [c, a] })))
    .mockResolvedValueOnce(response([200, 'json', JSON.stringify({ items: [b] })]));
  const keys = [a, b, c].map((i) => ({ key: i.citekey, library: i.libraryID }));
  expect(await getItemJSONFromCiteKeys(keys, db)).toEqual([a, b, c]);
  expect(query).toHaveBeenCalledTimes(2);
});

it('does not use stale or ambiguous citekeys for an update', async () => {
  const one = { citekey: 'A', library: 'private' };
  const two = { citekey: 'A', library: 'group' };
  const groups = [
    { name: 'private', id: 1 },
    { name: 'group', id: 2 },
  ];
  query
    .mockResolvedValueOnce(response([one]))
    .mockResolvedValueOnce(response(groups))
    .mockResolvedValueOnce(response([one, two]))
    .mockResolvedValueOnce(response(groups));
  expect(await getLibForCiteKey('A', db)).toBe(1);
  expect(await getLibForCiteKey('A', db)).toBeNull();
});
