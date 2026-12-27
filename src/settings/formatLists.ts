import { App, Modal, Setting, SettingGroup, type SettingDefinitionList } from 'obsidian';
import type ZoteroConnector from '../main';
import type { CitationFormat, ExportFormat } from '../types';
import type { SettingsTree } from '../searchable-settings';
import { resolveUpdateLibraryNoteFormat } from '../updateLibraryNote';
import { confirmAction } from '../utils/settings/confirm';
import { commitSettings } from '../utils/settings/save-queue';
import { observe } from '../utils/settings/lifecycle';
import { citationFields, importFields } from './formatSettings';
import { templateSearch } from './FormatSuggest';
import i18n from '../i18n/config';

const tr = (key: string) => i18n.t('settings.' + key);
type Entry = CitationFormat | ExportFormat;
type Editor<T> = (host: HTMLElement, draft: T, change: (value: T) => void) => void;

export class FormatModal<T extends Entry> extends Modal {
  private draft: T;
  private busy = false;

  constructor(app: App, private title: string, initial: T, private renderFields: Editor<T>,
    private commit: (value: T) => Promise<void>, private warnRename = false,
    private signal?: AbortSignal) {
    super(app);
    this.draft = { ...initial };
  }

  private stop = () => this.close();

  onOpen() {
    if (this.signal?.aborted) return this.close();
    this.signal?.addEventListener('abort', this.stop, { once: true });
    this.setTitle(this.title);
    const host = new SettingGroup(this.contentEl).listEl;
    this.renderFields(host, this.draft, value => { this.draft = value; });
    if (this.warnRename) this.contentEl.createEl('p', { text: tr('editor.rename'), cls: 'setting-item-description' });
    const error = this.contentEl.createDiv({ cls: 'mod-warning', attr: { role: 'alert' } });
    const actions = new Setting(this.contentEl);
    actions.addButton(b => b.setButtonText(tr('editor.cancel')).onClick(() => { if (!this.busy) this.close(); }))
      .addButton(b => b.setButtonText(tr('editor.save')).setCta().onClick(async () => {
        if (this.busy) return;
        this.busy = true;
        actions.setDisabled(true);
        try {
          await this.commit({ ...this.draft });
          this.close();
        } catch (e) {
          error.setText(e instanceof FormatError ? e.message : tr('editor.failure'));
        } finally {
          this.busy = false;
          actions.setDisabled(false);
        }
      }));
  }

  onClose() {
    this.signal?.removeEventListener('abort', this.stop);
    this.contentEl.empty();
  }
}

class FormatError extends Error {}

export function validatePaths(format: ExportFormat) {
  const note = format.outputPathTemplate?.trim().replace(/\\/g, '/') || '';
  const images = format.imageOutputPathTemplate?.trim().replace(/\\/g, '/').replace(/\/+$/, '') || '';
  if (!/\.md$/i.test(note) || note.toLowerCase() === images.toLowerCase() ||
      [note, images].some(p => p.split('/').includes('..'))) {
    throw new FormatError(i18n.t('notices.badFormat'));
  }
}

interface Collection<T extends Entry> {
  read: () => T[];
  replace: (entries: T[]) => void;
  create: (number: number) => T;
  render: Editor<T>;
  register: (entry: T) => void;
  unregister: (entry: T) => void;
  prefix: string;
  otherIds: () => string[];
}

// Existing command IDs depend on the name. Do not touch registrations until persistence succeeds.
export function formatList<T extends Entry>(plugin: ZoteroConnector, formats: Collection<T>,
  kind: 'citation' | 'import', refresh: () => void): SettingDefinitionList {
  const entries = formats.read();
  const displayed = entries.slice();
  let confirming = false;
  const aliases = ['CSL', 'Pandoc', 'BibLaTeX', 'Nunjucks', tr(kind + '.heading'), tr('import.templateFile'),
    tr('citation.outputFormat'), tr('citation.citationStyle'), tr('import.imageOutputPath'), tr('import.outputPath')];
  const add = tr(kind + '.addButton');
  let busy = false;

  async function apply(previous?: T, next?: T) {
    if (busy || plugin.settingsWriter.isClosed() || entries !== formats.read()) {
      throw new FormatError(tr('editor.stale'));
    }
    if (next && 'outputPathTemplate' in next) validatePaths(next);
    if (next && !next.name.trim()) throw new FormatError(tr('editor.empty'));
    if (next && (entries.some(e => e !== previous && e.name === next.name) ||
        formats.otherIds().includes(formats.prefix + next.name))) {
      throw new FormatError(tr('editor.duplicate'));
    }
    const updated = entries.slice();
    if (previous) {
      const index = entries.indexOf(previous);
      if (index < 0) throw new FormatError(tr('editor.stale'));
      updated.splice(index, 1, ...(next ? [next] : []));
    } else if (next) updated.unshift(next);

    busy = true;
    try {
      formats.replace(updated);
      await commitSettings(undo => plugin.saveSettings(0, undo), () => {
        if (formats.read() === updated) formats.replace(entries);
      });
      if (plugin.settingsWriter.isClosed() || formats.read() !== updated) return;
      if (previous) formats.unregister(previous);
      if (next) formats.register(next);
      if (previous && previous.name !== next?.name) {
        const duplicate = updated.find(e => e.name === previous.name);
        if (duplicate) formats.register(duplicate);
      }
      refresh();
    } finally {
      busy = false;
    }
  }

  function edit(entry?: T) {
    const initial = entry ?? formats.create(entries.length + 1);
    new FormatModal(plugin.app, entry?.name || add, initial, formats.render,
      draft => apply(entry, draft), !!entry, plugin.settingsWriter.signal).open();
  }

  return {
    type: 'list', heading: tr(kind === 'citation' ? 'citation.heading' : 'import.customImportFormats'),
    addItem: { name: add, action: () => edit() },
    emptyState: tr("editor.noFormats"),
    onDelete: observe(async index => {
      const entry = displayed[index];
      const current = () => !busy && !plugin.settingsWriter.isClosed() &&
        formats.read() === entries && entries[index] === entry;
      if (!entry || confirming || !current()) return;
      confirming = true;
      try {
        // Wait for native list keyboard handling to restore row focus first.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (!current()) return;
        const accepted = await confirmAction(plugin.app, tr('editor.confirmDelete'), entry.name,
          tr('buttons.delete'), tr('editor.cancel'), plugin.settingsWriter.signal);
        if (accepted && current()) await apply(entry);
      } finally {
        confirming = false;
      }
    }),
    items: entries.map(entry => ({
      name: entry.name, aliases,
      desc: 'format' in entry ? entry.format : entry.templatePath || entry.outputPathTemplate,
      action: () => edit(entry)
    }))
  };
}

export function addFormatLists(tree: SettingsTree, plugin: ZoteroConnector, refresh: () => void) {
  const { app, settings } = plugin;
  const citations = tree.page('citation.heading');
  const imports = tree.page('import.heading');
  const renderImport: Editor<ExportFormat> = (host, format, change) =>
    importFields(app, host, format, change, templateSearch(app));
  const empty: ExportFormat = {
    name: 'Import Here', outputPathTemplate: '{{citekey}}.md', imageOutputPathTemplate: '', imageBaseNameTemplate: ''
  };

  citations.push({
    name: tr('citation.outputFormat'), desc: tr('citation.description'), aliases: [tr('citation.addButton'), 'CSL', 'BibLaTeX', 'Pandoc']
  });
  const citeList = formatList<CitationFormat>(plugin, {
    prefix: 'zdc-', otherIds: () => settings.exportFormats.map(f => 'zdc-exp-' + f.name),
    read: () => settings.citeFormats, replace: entries => { settings.citeFormats = entries; },
    create: n => ({ name: 'Format #' + n, format: 'formatted-citation' }),
    render: (host, format, change) => citationFields(app, host, format, change),
    register: entry => plugin.addFormatCommand(entry), unregister: entry => plugin.removeFormatCommand(entry)
  }, 'citation', refresh);
  citations.push(citeList);

  const fixed = (key: 'importHereFormat' | 'updateLibraryNoteFormat', title: string) => {
    const update = key === 'updateLibraryNoteFormat';
    return {
      name: tr(title), desc: update ? tr('import.updateItemNoteDescription') : undefined,
      aliases: ['CSL', 'Nunjucks', tr('import.templateFile'), tr('import.outputPath')],
      action: () => {
        const previous = settings[key];
        const initial = (update ? resolveUpdateLibraryNoteFormat(settings) : previous) ?? empty;
        new FormatModal(app, tr(title), initial,
          (host, draft, change) => importFields(app, host, draft, change, templateSearch(app), update),
          async value => {
            if (settings[key] !== previous || plugin.settingsWriter.isClosed()) throw new FormatError(tr('editor.stale'));
            if (!update) validatePaths(value);
            settings[key] = value;
            await commitSettings(undo => plugin.saveSettings(0, undo), () => {
              if (settings[key] !== value) return;
              if (previous) settings[key] = previous;
              else delete settings[key];
            });
            if (!plugin.settingsWriter.isClosed()) refresh();
          }, false, plugin.settingsWriter.signal).open();
      }
    };
  };
  imports.push({type: 'list', items: [
    fixed('importHereFormat', 'import.importHereSettings'),
    fixed('updateLibraryNoteFormat', 'import.updateItemNoteSettings')
  ]});
  imports.push(formatList<ExportFormat>(plugin, {
    prefix: 'zdc-exp-', otherIds: () => settings.citeFormats.map(f => 'zdc-' + f.name),
    read: () => settings.exportFormats, replace: entries => { settings.exportFormats = entries; },
    create: n => ({ ...empty, name: 'Import #' + n, outputPathTemplate: '{{citekey}}.md',
      imageOutputPathTemplate: '{{citekey}}/', imageBaseNameTemplate: 'image' }),
    render: renderImport, register: entry => plugin.addExportCommand(entry),
    unregister: entry => plugin.removeExportCommand(entry)
  }, 'import', refresh));
}
