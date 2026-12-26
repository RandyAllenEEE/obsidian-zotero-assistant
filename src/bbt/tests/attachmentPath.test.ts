import type { Vault } from 'obsidian';
import { annotationPath, captureAttachmentFolder } from '../attachmentPath';

it.each([['.', 'Notes'], ['./', 'Notes'], ['./images', 'Notes/images'], ['/', ''], ['assets', 'assets']])(
  'captures %s before opening the picker and preserves stable annotation names', async (pref, expected) => {
    const vault = {
      getConfig: () => pref,
      getFolderByPath: (path: string) => ({ path }),
    } as unknown as Vault;
    const folder = captureAttachmentFolder(vault, 'Notes');
    pref = 'another';
    expect(folder).toBe(expected);
    const file = [expected, 'ABC123.png'].filter(Boolean).join('/');
    expect(await annotationPath(vault, folder, 'ABC123', 'png')).toBe(file);
    expect(await annotationPath(vault, folder, 'ABC123', 'png')).toBe(file);
  });

it.each([{}, { getConfig: () => 42 }, { getConfig: () => { throw Error(); } },
  { getConfig: () => '../oops' }])('does not silently write to the root for unknown targets', async api => {
  const vault = api as unknown as Vault;
  expect(await annotationPath(vault, captureAttachmentFolder(vault), 'ABC', 'png')).toBeNull();
});
it('skips failed folder creation', async () => {
  const vault = { getFolderByPath: () => null, createFolder: async () => { throw Error(); } } as unknown as Vault;
  expect(await annotationPath(vault, 'assets', 'ABC', 'png')).toBeNull();
});
