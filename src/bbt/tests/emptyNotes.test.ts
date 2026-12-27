import { noteExportPrompt, insertNotesIntoCurrentDoc } from '../exportNotes';

jest.mock('obsidian', () => ({ Notice: jest.fn(), normalizePath: (s: string) => s }), { virtual: true });
jest.mock('../cayw', () => ({ getCiteKeys: async () => [{ key: 'A', library: 1 }] }));
jest.mock('../jsonRPC', () => ({
  getItemJSONFromCiteKeys: async () => [{ citationKey: 'A', notes: [] }],
}));
jest.mock('../../i18n/config', () => ({ t: (s: string) => s }));

it('does not clear a selection or a file for a blank note', async () => {
  const editor = { replaceSelection: jest.fn() };
  const vault = {
    getAbstractFileByPath: jest.fn(),
    getFileByPath: jest.fn(),
    create: jest.fn(),
    process: jest.fn(),
  };
  Object.defineProperty(globalThis, 'app', { configurable: true, value: { vault } });
  const notes = { blank: '  \n', empty: '' };
  insertNotesIntoCurrentDoc(editor as any, Object.values(notes));
  expect(editor.replaceSelection).not.toHaveBeenCalled();
  expect(await noteExportPrompt({ database: 'Zotero' }, '')).toEqual([]);
  expect(vault.create).not.toHaveBeenCalled();
  expect(vault.process).not.toHaveBeenCalled();
  insertNotesIntoCurrentDoc(editor as any, [...Object.values(notes), 'first', 'second']);
  expect(editor.replaceSelection).toHaveBeenCalledWith('first\n\nsecond');
});
