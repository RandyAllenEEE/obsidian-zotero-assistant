import { attachmentFolder, embeddedImage, ImagePlan } from '../attachmentPath';
import { localRead } from '../connection';
import { promises as fs } from 'fs';

jest.mock('obsidian', () => ({ normalizePath: (p: string) => p }), { virtual: true });
jest.mock('../connection', () => ({ localRead: jest.fn() }));
jest.mock('fs', () => ({ promises: { readFile: jest.fn() } }));
jest.mock('../../i18n/config', () => ({ t: (s: string) => s }));
const read = jest.mocked(localRead);
const files = new Map<string, { path: string; bytes: ArrayBuffer }>();
const vault = {
  getFileByPath: (path: string) => files.get(path) ?? null,
  adapter: { exists: () => true },
  createBinary: jest.fn(async (path, bytes) => {
    const file = { path, bytes };
    files.set(path, file);
    return file;
  }),
  readBinary: (file: { bytes: ArrayBuffer }) => file.bytes,
  delete: (file: { path: string }) => files.delete(file.path),
};
const getAvailablePathForAttachment = jest.fn();
beforeEach(() => {
  files.clear();
  jest.clearAllMocks();
  Object.defineProperty(globalThis, 'app', {
    configurable: true,
    value: { vault, fileManager: { getAvailablePathForAttachment } },
  });
});

it.each(['Notes', 'Notes/images', '', 'assets'])(
  'keeps %s and resolves an existing name by content',
  async (dir) => {
    getAvailablePathForAttachment.mockResolvedValue([dir, 'A 1.png'].filter(Boolean).join('/'));
    (fs.readFile as jest.Mock).mockResolvedValue(Buffer.from('same'));
    for (let i = 0; i < 2; i++) {
      const plan = new ImagePlan('Notes/paper.md');
      expect(await plan.add('input.png', 'A.png', 'x')).toBe([dir, 'A.png'].filter(Boolean).join('/'));
      await plan.commit(
        async () => true,
        () => true
      );
    }
    expect(getAvailablePathForAttachment).toHaveBeenCalledWith('A.png', 'Notes/paper.md');
    expect(vault.createBinary).toHaveBeenCalledTimes(1);
  }
);

it('never falls back to the root when resolution fails or escapes the vault', async () => {
  getAvailablePathForAttachment.mockResolvedValueOnce('../bad/a.png').mockRejectedValueOnce(Error());
  await expect(attachmentFolder('a.md', 'a.png')).rejects.toThrow();
  await expect(attachmentFolder('a.md', 'a.png')).rejects.toThrow();
});

it('keeps same-coordinate images separate and rolls back only new files after a failed write', async () => {
  (fs.readFile as jest.Mock)
    .mockResolvedValueOnce(Buffer.from('a'))
    .mockResolvedValueOnce(Buffer.from('b'));
  const plan = new ImagePlan('a.md');
  expect(await plan.add('a.png', 'image.png', '1', 'assets')).toBe('assets/image.png');
  expect(await plan.add('b.png', 'image.png', '2', 'assets')).toBe('assets/image-2.png');
  expect(files.size).toBe(0);
  await expect(
    plan.commit(
      async () => {
        throw Error('stale');
      },
      () => true
    )
  ).rejects.toThrow('stale');
  expect(files.size).toBe(0);
});

const db = { database: 'Zotero' } as const;
const data = {
  key: 'IMAGE123',
  itemType: 'attachment',
  linkMode: 'embedded_image',
  contentType: 'image/png',
  parentItem: 'PARENT12',
};
it.each([
  ['users/123', 'users/0'],
  ['groups/123', 'groups/123'],
])('binds images to %s and their parent note', async (uri, prefix) => {
  read.mockResolvedValueOnce(JSON.stringify({ data })).mockResolvedValueOnce('file:///E:/a%20b.png');
  const result = await embeddedImage(
    db,
    { uri: 'http://zotero.org/' + uri + '/items/PARENT12' },
    data.key
  );
  expect(result).toMatch(/a b\.png$/);
  expect(read).toHaveBeenLastCalledWith(db, '/api/' + prefix + '/items/IMAGE123/file/view/url');
});

it('rejects an unrelated attachment before requesting a path', async () => {
  read.mockResolvedValueOnce(JSON.stringify({ data }));
  await expect(
    embeddedImage(db, { uri: 'http://zotero.org/users/12/items/AAAAAAAA' }, data.key)
  ).rejects.toThrow();
  expect(read).toHaveBeenCalledTimes(1);
});
