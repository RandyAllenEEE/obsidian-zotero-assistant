import type ZoteroConnector from '../main';
import type { CitationFormat } from '../types';
import { confirmAction } from '../utils/settings/confirm';
jest.mock('../utils/settings/confirm', () => ({ confirmAction: jest.fn() }));
import { formatList, validatePaths } from './formatLists';

const mockButtons: Record<string, () => Promise<void>> = {};
const mockError = jest.fn();
let change: (format: CitationFormat) => void;

jest.mock('../i18n/config', () => ({ t: (key: string) => key }));
jest.mock('obsidian', () => ({
  AbstractInputSuggest: class {},
  Modal: class {
    contentEl = { createDiv: () => ({ setText: mockError }), createEl: jest.fn(), empty: jest.fn() };
    setTitle() {}
    open() { (this as any).onOpen(); }
    close() { (this as any).onClose(); }
  },
  SettingGroup: class {},
  Setting: class {
    setDisabled() { return this; }
    addButton(configure: any) {
      let name: string;
      configure({
        setButtonText(value: string) { name = value; return this; },
        setCta() { return this; },
        setDisabled() {},
        onClick(callback: any) { mockButtons[name] = callback; }
      });
      return this;
    }
  }
}), { virtual: true });

const entry = (name: string): CitationFormat => ({ name, format: 'pandoc' });
const save = () => mockButtons['settings.editor.save']();
function setup() {
  let entries = [entry('A'), entry('B')];
  const read = () => entries;
  const replace = (values: CitationFormat[]) => { entries = values; };
  const register = jest.fn(), unregister = jest.fn(), refresh = jest.fn();
  const saveSettings = jest.fn().mockResolvedValue(undefined);
  const plugin = { settingsWriter: { isClosed: () => false }, saveSettings } as unknown as ZoteroConnector;
  const list = formatList(plugin, {
    read, replace, create: () => entry('C'), register, unregister, prefix: 'zdc-',
    render: (_, __, set) => { change = set; }, otherIds: () => ['zdc-exp-test']
  }, 'citation', refresh);
  return { list, read, replace, register, unregister, refresh, saveSettings };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(confirmAction).mockResolvedValue(true);
});
it('discards a new draft on cancel', () => {
  const { list, read, saveSettings } = setup();
  (list.addItem as any).action();
  change(entry('edited'));
  mockButtons['settings.editor.cancel']();
  expect(read()).toHaveLength(2);
  expect(saveSettings).not.toHaveBeenCalled();
});
it.each(['', '  ', 'B', 'exp-test'])('rejects invalid or conflicting names %s', async name => {
  const { list, saveSettings } = setup();
  (list.items as any)[0].action();
  change(entry(name));
  await save();
  expect(mockError).toHaveBeenCalled();
  expect(saveSettings).not.toHaveBeenCalled();
});
it('keeps registrations until persistence succeeds, retries the same draft once', async () => {
  const { list, read, saveSettings, unregister, register, refresh } = setup();
  const initial = read();
  (list.items as any)[0].action();
  change(entry('D'));
  saveSettings.mockRejectedValueOnce(new Error('offline'));
  await save();
  expect(read()).toBe(initial);
  expect(unregister).not.toHaveBeenCalled();
  await Promise.all([save(), save()]);
  expect(unregister).toHaveBeenCalledWith(initial[0]);
  expect(register).toHaveBeenCalledWith(entry('D'));
  expect(register).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(read().map(e => e.name)).toEqual(['D', 'B']);
});
it('does not delete a newer list through an old row', async () => {
  const { list, read, replace, saveSettings } = setup();
  replace(read().slice().reverse());
  (list.items as any)[0].action();
  await save();
  expect(mockError).toHaveBeenCalledWith('settings.editor.stale');
  expect(saveSettings).not.toHaveBeenCalled();
});
it('deleting one historical duplicate keeps the remaining command', async () => {
  const { list, read, register } = setup();
  read()[1].name = 'A';
  await list.onDelete?.(0);
  expect(read()).toHaveLength(1);
  expect(register).toHaveBeenCalledWith(read()[0]);
});

it('cancels without changing settings or commands', async () => {
  const { list, saveSettings, unregister } = setup();
  jest.mocked(confirmAction).mockResolvedValueOnce(false);
  await list.onDelete?.(0);
  expect(saveSettings).not.toHaveBeenCalled();
  expect(unregister).not.toHaveBeenCalled();
});

it('ignores repeated Delete and a replaced row during confirmation', async () => {
  const { list, read, saveSettings } = setup();
  let answer!: (ok: boolean) => void;
  const prompt = new Promise<boolean>(resolve => { answer = resolve; });
  jest.mocked(confirmAction).mockReturnValueOnce(prompt);
  const pending = list.onDelete?.(0);
  void list.onDelete?.(0);
  await new Promise(resolve => setTimeout(resolve, 0));
  read().reverse();
  answer(true);
  await pending;
  expect(confirmAction).toHaveBeenCalledTimes(1);
  expect(saveSettings).not.toHaveBeenCalled();
});

it.each(['{{citekey}}/', '../test.md', 'folder/missing-extension'])('rejects invalid note path %s', outputPathTemplate => {
  expect(() => validatePaths({outputPathTemplate} as any)).toThrow('notices.badFormat');
});

it('rejects an image folder that is the note path', () => {
  expect(() => validatePaths({outputPathTemplate:'A.md', imageOutputPathTemplate:'a.md/'} as any)).toThrow('notices.badFormat');
});
