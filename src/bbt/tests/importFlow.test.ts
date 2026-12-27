/** @jest-environment jsdom */
import { Notice } from 'obsidian';
import { promises as fs } from 'fs';
import { pathToFileURL } from 'url';
import { summarizePdf } from '../../ai/ZoteroAutoSummarize';
import { getExePath } from '../../helpers';
import { getCiteKeys } from '../cayw';
import { localRead } from '../connection';
import { convertNativeAnnotation, dataExplorerPrompt, exportToMarkdown } from '../export';
import { noteExportPrompt } from '../exportNotes';
import { extractAnnotations } from '../extractAnnotations';
import {
  getAttachmentsFromCiteKey,
  getItemJSONFromCiteKeys,
  getItemJSONFromRelations,
} from '../jsonRPC';
import { frontmatter } from '../importTarget';

jest.mock(
  'obsidian',
  () => ({
    moment: require('moment'),
    Notice: jest.fn(),
    MarkdownView: class {},
    normalizePath: (s: string) => s.replace(/\/+$/g, ''),
    getFrontMatterInfo: (s: string) => {
      const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(s);
      return m ? { exists: true, frontmatter: m[1], contentStart: m[0].length } : { exists: false };
    },
    parseYaml: (s: string) => require('js-yaml').safeLoad(s),
    stringifyYaml: (o: object) => require('js-yaml').safeDump(o),
    htmlToMarkdown: (html: string) =>
      new globalThis.DOMParser().parseFromString(html, 'text/html').body.textContent,
  }),
  { virtual: true }
);
jest.mock('../../helpers', () => ({ getExePath: jest.fn(), getVaultRoot: () => 'vault' }));
jest.mock('../../i18n/config', () => ({ t: (key: string) => key }));
jest.mock('../../ai/ZoteroAutoSummarize', () => ({ summarizePdf: jest.fn() }));
jest.mock('../extractAnnotations', () => ({ extractAnnotations: jest.fn() }));
jest.mock('../connection', () => ({ localRead: jest.fn() }));
jest.mock('../cayw', () => ({
  getCiteKeys: jest.fn(),
  getCiteKeyFromAny: (i) => (i?.citationKey ? { key: i.citationKey, library: i.libraryID } : null),
}));
jest.mock('../jsonRPC', () => ({
  getItemJSONFromCiteKeys: jest.fn(),
  getAttachmentsFromCiteKey: jest.fn(),
  getIssueDateFromCiteKey: async () => require('moment')('2024-01-01'),
  getBibFromCiteKey: async () => '[1] Article',
  getCollectionFromCiteKey: async () => [],
  getItemJSONFromRelations: jest.fn(),
}));

const template = [
  '---',
  'title: {{title | dump}}',
  '---',
  '{{markdownNotes}}',
  '{% persist "notes" %}{% if lastImportDate.valueOf() == 0 %}My notes{% endif %}{% endpersist %}',
  '{% for a in annotations %}{{a.imageBaseName}}{% endfor %}',
  '{% persist "annotations" %}{% for a in annotations | filterby("date","dateafter",lastImportDate) %}{{a.annotatedText}}{% endfor %}{% endpersist %}',
].join('\n');
const config: any = {
  settings: { database: 'Zotero', autoSummarize: true, exportFormats: [], citeFormats: [] },
  database: { database: 'Zotero' },
  exportFormat: {
    name: 'Test',
    templatePath: 'Test.md',
    outputPathTemplate: '{{title}}.md',
    imageOutputPathTemplate: 'assets/',
    imageBaseNameTemplate: 'image',
  },
};
const makeKey = (key: string) => ({ key, library: 1 });
const attachment = { path: 'mock.pdf', uri: 'http://zotero.org/users/1/items/TESTPDF1' };
function article(key: string, image = false) {
  return {
    citationKey: key,
    title: key,
    libraryID: 1,
    tags: [],
    creators: [],
    itemType: 'journalArticle',
    uri: 'http://zotero.org/users/1/items/ARTICLE1',
    attachments: [] as any[],
    notes: image
      ? [
          {
            key: 'PARENT12',
            uri: 'http://zotero.org/users/1/items/PARENT12',
            note: '<p>Before<img data-attachment-key="IMAGE123" />After</p>',
          },
        ]
      : ([] as any[]),
  };
}

const docs = new Map<string, { path: string; value: any }>();
const set = (path: string, value: any) => {
  const file = { path, value };
  docs.set(path, file);
  return file;
};
const note = (path: string) => docs.get(path)?.value as string;
const vault = {
  getFileByPath: (path: string) => docs.get(path) ?? null,
  getAbstractFileByPath: (path: string) => docs.get(path) ?? null,
  adapter: { exists: async () => true },
  read: async (file) => file.value,
  cachedRead: async (file) => file.value,
  readBinary: async (file) => file.value,
  process: jest.fn(async (file, fn) => {
    file.value = fn(file.value);
  }),
  create: jest.fn(set),
  createBinary: jest.fn(set),
  delete: async (file) => docs.delete(file.path),
};
const mockItems = jest.mocked(getItemJSONFromCiteKeys);
const fetchImage = jest.mocked(localRead);
const run = (...keys: string[]) => exportToMarkdown(config, 'plugin', keys.map(makeKey));
const warning = jest.mocked(Notice);
beforeEach(() => {
  jest.resetAllMocks();
  docs.clear();
  set('Test.md', template);
  vault.create.mockImplementation(set);
  vault.createBinary.mockImplementation(set);
  vault.process.mockImplementation(async (file, fn) => {
    file.value = fn(file.value);
  });
  Object.defineProperty(globalThis, 'app', {
    configurable: true,
    value: {
      vault,
      workspace: { getLeavesOfType: () => [] },
      fileManager: { getAvailablePathForAttachment: async (name) => 'assets/' + name },
      metadataCache: { getFileCache: (file) => ({ frontmatter: frontmatter(file.value).fields }) },
    },
  });
  jest.mocked(getExePath).mockReturnValue('no-tool');
  jest.mocked(getAttachmentsFromCiteKey).mockResolvedValue([]);
  jest.mocked(getCiteKeys).mockResolvedValue([makeKey('B')]);
  mockItems.mockImplementation(async (keys) => keys.map((k) => article(k.key, k.key === 'B')));
  fetchImage.mockImplementation(async (_, url) =>
    url.endsWith('/url')
      ? pathToFileURL('fixture.png').href
      : JSON.stringify({
          key: 'IMAGE123',
          data: {
            itemType: 'attachment',
            contentType: 'image/png',
            parentItem: 'PARENT12',
            linkMode: 'embedded_image',
          },
        })
  );
  jest.spyOn(fs, 'readFile').mockResolvedValue(Buffer.from('fixture'));
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('keeps B untouched, continues with C, then retries and reuses B without losing the persist block', async () => {
  const old =
    '---\ncitekey: B\nlatest_import_time: 2023-01-01\nscore: old\nproject: old\n---\n' +
    '%% begin notes %%手写分析\n\n  $x$%% end notes %%\n%% Import Date: 2023-01-01T00:00:00Z %%\n';
  set('B.md', old);
  set('assets/existing.png', new Uint8Array([1]).buffer);
  const before = note('assets/existing.png');
  fetchImage.mockRejectedValueOnce(Error('offline'));
  expect(await run('A', 'B', 'C')).toEqual(['A.md', 'C.md']);
  expect(note('B.md')).toBe(old);
  expect(note('assets/existing.png')).toBe(before);
  expect(vault.createBinary).not.toHaveBeenCalled();
  expect(warning).toHaveBeenCalledWith(expect.stringContaining('B.md'), 12000);
  expect(summarizePdf).toHaveBeenCalledTimes(2);
  expect(await run('B')).toEqual(['B.md']);
  expect(await run('B')).toEqual(['B.md']);
  const content = note('B.md');
  expect(content).toContain('Before![](assets/IMAGE123.png)After');
  expect(content).toContain('手写分析\n\n  $x$');
  expect(content).not.toMatch(/score:|project:/);
  expect(frontmatter(content).fields.citekey).toBe('B');
  expect(vault.createBinary).toHaveBeenCalledTimes(1);
  expect(summarizePdf).toHaveBeenCalledTimes(2);
});

it('handles incomplete first imports and generates a summary once after successful repair', async () => {
  fetchImage.mockRejectedValueOnce(Error('offline'));
  expect(await run('B')).toEqual([]);
  expect(note('B.md')).toContain('BeforeAfter');
  expect(frontmatter(note('B.md')).fields.latest_import_time).toBeNull();
  expect(note('B.md')).not.toContain('%% Import Date:');
  // The metadata cache can lag behind a successful write.
  app.metadataCache.getFileCache = () => null;
  expect(summarizePdf).not.toHaveBeenCalled();
  await run('B');
  await run('B');
  expect(note('B.md').match(/My notes/g)).toHaveLength(1);
  expect(summarizePdf).toHaveBeenCalledTimes(1);
});

it('retries incremental annotation images even when the annotation predates a partial import', async () => {
  set(
    'Test.md',
    'Article\n{% persist "annotations" %}{% for a in annotations | filterby("date","dateafter",lastImportDate) %}{{a.imageRelativePath}}{% endfor %}{% endpersist %}'
  );
  mockItems.mockImplementation(async () => [{ ...article('A'), attachments: [{ ...attachment }] }]);
  const annotation = { key: 'DATA1234', annotationType: 'image', dateModified: '2020-01-01' };
  jest
    .mocked(getAttachmentsFromCiteKey)
    .mockResolvedValueOnce([{ ...attachment, annotations: [annotation] }])
    .mockResolvedValue([
      { ...attachment, annotations: [{ ...annotation, annotationImagePath: 'fixture.png' }] },
    ]);
  expect(await run('A')).toEqual([]);
  expect(await run('A')).toEqual(['A.md']);
  expect(await run('A')).toEqual(['A.md']);
  expect(note('A.md').match(/assets\/image-DATA1234.png/g)).toHaveLength(1);
});

it('rejects collisions across two different items, and updates unrelated notes', async () => {
  mockItems.mockResolvedValueOnce([article('A'), { ...article('B'), title: 'A' }, article('C')]);
  expect(await run('A', 'B', 'C')).toEqual(['C.md']);
  expect(docs.has('A.md')).toBe(false);
});

it('detects edits inside the atomic write and removes only uncommitted images', async () => {
  set('B.md', 'original');
  vault.process.mockImplementationOnce(async (file, fn) => {
    file.value = 'manual edit';
    file.value = fn(file.value);
  });
  expect(await run('B')).toEqual([]);
  expect(note('B.md')).toBe('manual edit');
  expect(docs.has('assets/IMAGE123.png')).toBe(false);
  expect(summarizePdf).not.toHaveBeenCalled();
});

it('does not write on invalid template YAML or cancellation', async () => {
  set('Test.md', '---\ninvalid: [\n---\ncontent');
  expect(await run('A')).toEqual([]);
  expect(vault.create).not.toHaveBeenCalled();
  const abort = new AbortController();
  abort.abort();
  await exportToMarkdown({ ...config, signal: abort.signal }, 'plugin', [makeKey('A')]);
  expect(vault.create).not.toHaveBeenCalled();
});

it('imports an inline image through ordinary and editor commands without a PDF', async () => {
  expect(await noteExportPrompt(config.database, 'folder')).toEqual(['folder/B.md']);
  expect(note('folder/B.md')).toBe('Before![](assets/IMAGE123.png)After');
  const editor = { replaceSelection: jest.fn() } as any;
  await noteExportPrompt(config.database, '', undefined, undefined, {
    editor,
    path: 'test.md',
    isCurrent: () => true,
  });
  expect(editor.replaceSelection).toHaveBeenCalledWith(note('folder/B.md'));
  expect(vault.createBinary).toHaveBeenCalledTimes(1);
});

it('keeps the preview read-only and bounds relation recursion at one hop', async () => {
  const root = { ...article('B', true), relations: ['uri'] };
  const child = article('A', true);
  child.notes[0].relations = ['back'];
  mockItems.mockResolvedValueOnce([root]);
  jest.mocked(getItemJSONFromRelations).mockResolvedValueOnce([child]);
  expect(await dataExplorerPrompt(config.settings, 'plugin')).toHaveLength(1);
  expect(getItemJSONFromRelations).toHaveBeenCalledTimes(1);
  expect(fetchImage).not.toHaveBeenCalled();
  expect(vault.createBinary).not.toHaveBeenCalled();
});

it('recognizes page zero, empty coordinates and stable fallback names', () => {
  const a = convertNativeAnnotation(
    {
      key: 'ABCDEFGH',
      annotationPosition: { pageIndex: 0, rects: [] },
      annotationImagePath: 'test.png',
    },
    attachment,
    '',
    'assets',
    'image'
  );
  expect(a.page).toBe(1);
  expect(a.imageBaseName).toBe('image-ABCDEFGH.png');
  expect(a.desktopURI).toContain('page=1');
});

it('isolates the PDF tool output and cleans it up after extraction', async () => {
  jest.mocked(getExePath).mockReturnValue(__filename);
  mockItems.mockResolvedValueOnce([{ ...article('A'), attachments: [attachment] }]);
  jest.spyOn(fs, 'mkdtemp').mockResolvedValue('plugin/temp');
  jest.spyOn(fs, 'readdir').mockResolvedValue([]);
  jest.spyOn(fs, 'rmdir').mockResolvedValue();
  jest.mocked(extractAnnotations).mockResolvedValueOnce([{ imagePath: 'screenshot.png' }]);
  expect(await run('A')).toEqual(['A.md']);
  expect(extractAnnotations).toHaveBeenCalledWith(
    'mock.pdf',
    expect.objectContaining({ imageOutputPath: 'plugin/temp' }),
    __filename
  );
  expect(docs.has('assets/screenshot.png')).toBe(true);
  expect(fs.rmdir).toHaveBeenCalledWith('plugin/temp');
});

it('sanitizes title punctuation, guards traversal, and preserves an unrelated existing owner', async () => {
  mockItems.mockResolvedValueOnce([
    { ...article('A'), title: 'Paper: Topic?' },
    { ...article('C'), title: '../outside' },
    { ...article('D'), title: 'taken' },
  ]);
  set('taken.md', '---\ncitekey: OTHER\n---\nhandwritten');
  expect(await run('A', 'C', 'D')).toEqual(['Paper - Topic.md']);
  expect(note('taken.md')).toContain('handwritten');
  expect(vault.process).not.toHaveBeenCalled();
});

it('updates native annotations in two papers at identical coordinates, then reuses both paths', async () => {
  mockItems.mockImplementation(async (keys) =>
    keys.map(({ key }) => ({
      ...article(key),
      attachments: [{ ...attachment, path: key + '.pdf' }],
    }))
  );
  jest.mocked(getAttachmentsFromCiteKey).mockImplementation(async ({ key }) => [
    {
      path: key + '.pdf',
      annotations: [
        {
          key: key + '1234567',
          annotationImagePath: key + '.png',
          annotationType: 'image',
          annotationText: 'First annotation',
          dateModified: '2023-01-01T00:00:00Z',
          annotationPosition: { pageIndex: 0, rects: [[2, 3, 4, 5]] },
        },
      ],
    },
  ]);
  (fs.readFile as jest.Mock).mockImplementation(async (path: string) => Buffer.from(path));
  for (let i = 0; i < 2; i++) expect(await run('A', 'C')).toEqual(['A.md', 'C.md']);
  expect(note('A.md')).toContain('image-1-x2-y3.png');
  expect(note('C.md')).toContain('image-1-x2-y3-1-TESTPDF1-C1234567.png');
  expect(note('A.md').match(/First annotation/g)).toHaveLength(1);
  expect(vault.createBinary).toHaveBeenCalledTimes(2);
  expect([...docs.keys()].filter((p) => p.endsWith('.png'))).toHaveLength(2);
});

it('imports a double-marked image once and does not write when the selection changed', async () => {
  const item = article('B', true);
  item.notes[0].note = item.notes[0].note.replace(
    '<img',
    '<img data-annotation="%7B%22annotationKey%22%3A%22IMAGE123%22%7D"'
  );
  mockItems.mockResolvedValueOnce([item]);
  await run('B');
  expect(note('B.md').match(/IMAGE123.png/g)).toHaveLength(1);
  const editor = { replaceSelection: jest.fn() } as any;
  await noteExportPrompt(config.database, '', undefined, undefined, {
    editor,
    path: 'old.md',
    isCurrent: () => false,
  });
  expect(editor.replaceSelection).not.toHaveBeenCalled();
  expect(vault.createBinary).toHaveBeenCalledTimes(1);
});

it('does not report success on failure to save and continues the batch', async () => {
  vault.create.mockImplementationOnce(() => {
    throw Error('read only');
  });
  expect(await run('A', 'C')).toEqual(['C.md']);
  expect(summarizePdf).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledWith(expect.stringContaining('read only'), 12000);
});

it('updates a renamed note in place and checks its identity again at commit', async () => {
  const renamed = 'Research/2026 draft (1).md';
  const previous = '---\ncitekey: B\n---\n%% begin notes %%Personal%% end notes %%';
  const file = set(renamed, previous);
  const update = () =>
    exportToMarkdown(
      {
        ...config,
        exportFormat: { ...config.exportFormat, outputPathTemplate: renamed },
        isTargetCurrent: (path) => path === renamed && docs.get(renamed) === file,
      },
      'plugin',
      [makeKey('B')]
    );
  expect(await update()).toEqual([renamed]);
  expect(note(renamed)).toContain('Personal');
  expect(docs.has('B.md')).toBe(false);
  fetchImage.mockImplementationOnce(async () => {
    set(renamed, previous);
    return JSON.stringify({
      data: {
        key: 'IMAGE123',
        itemType: 'attachment',
        linkMode: 'embedded_image',
        parentItem: 'PARENT12',
        contentType: 'image/png',
      },
    });
  });
  expect(await update()).toEqual([]);
  expect(note(renamed)).toBe(previous);
});

it('imports one real note in a mixed selection while leaving empty targets alone', async () => {
  const mixed = ['A', 'B', 'C'].map(makeKey);
  jest.mocked(getCiteKeys).mockResolvedValue(mixed);
  set('A.md', 'original');
  const item = article('C');
  item.notes = [{ note: '<p>   </p>' }];
  mockItems.mockResolvedValueOnce([article('A'), article('B', true), item]);
  expect(await noteExportPrompt(config.database, '')).toEqual(['B.md']);
  expect(note('A.md')).toBe('original');
  expect(docs.has('C.md')).toBe(false);
  expect(note('B.md')).toContain('IMAGE123.png');
});

it('escapes the image path and reuses the file when an image appears twice', async () => {
  const item = article('B', true);
  item.notes[0].note += item.notes[0].note;
  mockItems.mockResolvedValueOnce([item]);
  const custom = {
    ...config,
    exportFormat: { ...config.exportFormat, imageOutputPathTemplate: '图 片 (2)/' },
  };
  expect(await exportToMarkdown(custom, 'plugin', [makeKey('B')])).toEqual(['B.md']);
  expect(note('B.md').split('![](%E5%9B%BE%20%E7%89%87%20%282%29/IMAGE123.png)')).toHaveLength(3);
  expect(vault.createBinary).toHaveBeenCalledTimes(1);
});

it('preserves an existing ordinary note if only one image is missing', async () => {
  set('B.md', 'saved reading notes');
  const item = article('B', true);
  item.notes.push({ ...item.notes[0], note: '<img data-attachment-key="BADKEY99">' });
  mockItems.mockResolvedValueOnce([item]);
  expect(await noteExportPrompt(config.database, '')).toEqual([]);
  expect(note('B.md')).toBe('saved reading notes');
  expect(vault.createBinary).not.toHaveBeenCalled();
  expect(vault.process).not.toHaveBeenCalled();
});

it('protects literal text resembling an image substitution token', async () => {
  const item = article('B', true);
  item.notes[0].note = '<p>ZoteroAssistantImage0End</p>' + item.notes[0].note;
  mockItems.mockResolvedValueOnce([item]);
  await run('B');
  expect(note('B.md')).toContain('ZoteroAssistantImage0End');
  expect(note('B.md').match(/IMAGE123.png/g)).toHaveLength(1);
});
