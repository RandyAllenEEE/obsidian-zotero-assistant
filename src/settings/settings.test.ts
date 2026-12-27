import { App, getLanguage } from 'obsidian';
import i18n, { detectAndSetLanguage } from '../i18n/config';
import type ZoteroConnector from '../main';
import { ZoteroConnectorSettingsTab } from './settings';

jest.mock(
  'obsidian',
  () => ({
    PluginSettingTab: class {
      name: string;
      constructor(_app: App, owner: ZoteroConnector) {
        this.name = owner.manifest.name;
      }
    },
    getLanguage: jest.fn(),
  }),
  { virtual: true }
);
jest.mock('./zoteroSettings', () => ({ zoteroSettings: jest.fn() }));

beforeAll(() => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    },
  });
});

const app = { vault: { config: { locale: 'zh' } } } as unknown as App;
const manifest = Object.freeze({ id: 'obsidian-zotero-assistant', name: 'Zotero Assistant' });
const owner = { manifest } as ZoteroConnector;
const title = () => {
  detectAndSetLanguage(app);
  return new ZoteroConnectorSettingsTab(app, owner).name;
};

afterEach(() => {
  localStorage.clear();
  void i18n.changeLanguage('en');
});

it.each([
  ['zh', 'Zotero助手'],
  ['zh-CN', 'Zotero助手'],
  ['zh-TW', 'Zotero助手'],
  ['en', 'Zotero Assistant'],
  ['de', 'Zotero Assistant'],
])('sets the native sidebar title before registration for %s', (lang, expected) => {
  jest.mocked(getLanguage).mockReturnValue(lang);
  expect(title()).toBe(expected);
  expect(owner.manifest.name).toBe('Zotero Assistant');
  expect(owner.manifest.id).toBe('obsidian-zotero-assistant');
});

it('uses the saved preference and resolves the title again on reload', () => {
  jest.mocked(getLanguage).mockReturnValue('zh');
  localStorage.setItem('obsidian-zotero-lang', 'en');
  expect(title()).toBe('Zotero Assistant');
  localStorage.removeItem('obsidian-zotero-lang');
  expect(title()).toBe('Zotero助手');
  expect(i18n.t('settings.general.heading')).toBe('常规设置');
});
