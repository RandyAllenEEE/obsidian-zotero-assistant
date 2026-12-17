import { observe } from '../utils/settings/lifecycle';
import { fieldsFor } from '../utils/settings/fields';
import { SettingsAccess } from '../utils/settings/access';
import * as obsidian from 'obsidian';
import { App, Notice } from 'obsidian';
import which from 'which';
import i18n from '../i18n/config';
import type {
  CitationFormat,
  CitationLinkType,
  ExportFormat,
  Format,
  ZoteroConnectorSettings
} from '../types';
import { Fields, SettingsTree } from '../searchable-settings';
import { getCitationLinkType } from '../bbt/citationLinks';
import { resolveUpdateLibraryNoteFormat } from '../updateLibraryNote';
import { checkEXEVersion, doesEXEExist } from '../helpers';
import { currentVersion, downloadAndExtract } from './AssetDownloader';
import { FormatSuggest, templateSearch } from './FormatSuggest';
import { changeOutputFormat, configureStyle } from './formatSettings';

type Settings = ZoteroConnectorSettings;
interface Actions {
  debouncedSave(): Promise<void>;
  readonly pendingSave: Promise<void>;
  updateSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
  addCiteFormat: (format: CitationFormat) => void;
  removeCiteFormat: (index: number) => void;
  updateCiteFormat: (index: number, value: CitationFormat) => void;
  addExportFormat: (format: ExportFormat) => void;
  removeExportFormat: (index: number) => void;
  updateExportFormat: (index: number, value: ExportFormat) => void;
}

const tr = (key: string) => i18n.t('settings.' + key);
const en = (key: string) => i18n.t('settings.' + key, { lng: 'en' });

export function zoteroSettings(
  app: App,
  settings: Settings,
  pdfDir: string,
  actions: Actions,
  refresh: (structure?: boolean) => void
) {
  const tree = new SettingsTree(tr, en);
  const access = new SettingsAccess(
    () => settings,
    () => actions.debouncedSave(),
    { optional: ['port', 'pdfExportImageOCR', 'pdfExportImageOCRLang', 'shouldConcat'] }
  );
  const set: Actions['updateSetting'] = (key, value) => {
    const pending = actions.updateSetting(key, value);
    if (['database', 'openNoteAfterImport', 'pdfExportImageOCR', 'autoSummarize'].includes(key))
      refresh(false);
    return pending;
  };
  const general = tree.page('general.heading');
  const main = tree.group(general, 'general');
  fieldsFor(main, access).field({
    name: 'general.database.label',
    desc: 'general.database.description',
    control: {
      type: 'dropdown',
      options: {
        Zotero: tr('general.database.options.zotero'),
        'Juris-M': tr('general.database.options.jurisM'),
        Custom: tr('general.database.options.custom')
      }
    },
    path: 'database',
    refresh: () => refresh(false),
    aliases: ['port', tr('general.portNumber.label')]
  });
  fieldsFor(main, access).field({
    name: 'general.portNumber.label',
    desc: 'general.portNumber.description',
    control: { type: 'number', placeholder: tr('general.portNumber.placeholder') },
    path: 'port',
    fromStorage: (value) => Number(value) || 0,
    toStorage: String,
    aliases: [],
    visible: () => settings.database === 'Custom'
  });
  fieldsFor(main, access).field({
    name: 'general.noteImportLocation.label',
    desc: 'general.noteImportLocation.description',
    control: { type: 'text', placeholder: tr('general.noteImportLocation.placeholder') },
    path: 'noteImportFolder'
  });
  const pdf = tree.group(general, 'pdf', undefined, 'zt-indent');
  pdf.custom(
    'pdf.heading',
    'pdf.description',
    (row) => {
      const path = settings.exeOverridePath;
      if (doesEXEExist(pdfDir, path)) {
        void checkEXEVersion(pdfDir, path)
          .then((version) => {
            if (version === 'v' + currentVersion) row.controlEl.setText(tr('pdf.upToDate'));
            else row.descEl.appendText(' ' + tr('pdf.needsUpdate'));
          })
          .catch(() => {});
      }
      if (!path)
        row.addButton((b) =>
          b.setButtonText(tr('buttons.download')).onClick(observe(async () => {
            b.setDisabled(true);
            try {
              if (await downloadAndExtract(pdfDir)) {
                await set('exeVersion', currentVersion);
                refresh();
              }
            } finally {
              b.setDisabled(false);
            }
          }))
        );
    },
    ['PDF', 'pdfannots2json']
  );
  function pathField(
    group: Fields,
    key: string,
    setting: 'exeOverridePath' | 'pdfExportImageTesseractPath' | 'pdfExportImageTessDataDir',
    directory = false
  ) {
    const find = setting === 'pdfExportImageTesseractPath';
    group.custom(
      key + '.label',
      key + '.description',
      (row) => {
        if (setting === 'exeOverridePath')
          row.descEl.createEl('a', {
            text: ' ' + tr('pdf.pathOverride.download'),
            href: 'https://github.com/mgmeyers/pdfannots2json/releases'
          });
        row.addText((text) => {
          text.setValue(settings[setting] || '').onChange((v) => set(setting, v));
          if (setting === 'exeOverridePath') text.inputEl.addEventListener('change', () => refresh());
          row.addExtraButton((btn) =>
            btn
              .setIcon(find ? 'search' : 'folder-open')
              .setTooltip(tr(key + (find ? '.find' : directory ? '.choose' : '.browse')))
              .onClick(observe(async () => {
                const path = find
                  ? await which('tesseract').catch(() => {
                      new Notice(tr('messages.tesseractNotFound'));
                      return '';
                    })
                  : require('electron').remote.dialog.showOpenDialogSync({
                      properties: [directory ? 'openDirectory' : 'openFile']
                    })?.[0];
                if (path) {
                  await set(setting, path);
                  text.setValue(path);
                  if (setting === 'exeOverridePath') refresh();
                }
              }))
          );
        });
      },
      [],
      () => setting === 'exeOverridePath' || !!settings.pdfExportImageOCR
    );
  }
  pathField(pdf, 'pdf.pathOverride', 'exeOverridePath');
  const behavior = tree.group(general, 'behavior');
  fieldsFor(behavior, access).field({
    name: 'general.globalImportFilter.label',
    desc: 'general.globalImportFilter.description',
    control: { type: 'toggle' },
    path: 'sanitizeTitles',
    fromStorage: Boolean
  });
  fieldsFor(behavior, access).field({
    name: 'general.openAfterImport.label',
    desc: 'general.openAfterImport.description',
    control: { type: 'toggle' },
    path: 'openNoteAfterImport',
    fromStorage: Boolean,
    refresh: () => refresh(false),
    aliases: [tr('general.whichNotesToOpen.label'), en('general.whichNotesToOpen.label')]
  });
  fieldsFor(behavior, access).field({
    name: 'general.whichNotesToOpen.label',
    desc: 'general.whichNotesToOpen.description',
    control: {
      type: 'dropdown',
      options: {
        'first-imported-note': tr('general.whichNotesToOpen.options.first'),
        'last-imported-note': tr('general.whichNotesToOpen.options.last'),
        'all-imported-notes': tr('general.whichNotesToOpen.options.all')
      }
    },
    path: 'whichNotesToOpenAfterImport',
    aliases: [],
    visible: () => !!settings.openNoteAfterImport
  });
  fieldsFor(behavior, access).field({
    name: 'general.annotationConcatenation.label',
    desc: 'general.annotationConcatenation.description',
    control: { type: 'toggle' },
    path: 'shouldConcat',
    fromStorage: Boolean
  });
  const images = tree.group(general, 'images', undefined, 'zt-indent');
  images.custom('image.heading', 'image.description', () => {});
  fieldsFor(images, access).field({
    name: 'image.format.label',
    control: { type: 'dropdown', options: { jpg: 'JPG', png: 'PNG' } },
    path: 'pdfExportImageFormat'
  });
  fieldsFor(images, access).field({
    name: 'image.quality.label',
    control: { type: 'number', min: 0, max: 100 },
    path: 'pdfExportImageQuality'
  });
  fieldsFor(images, access).field({
    name: 'image.dpi.label',
    control: { type: 'number', min: 0 },
    path: 'pdfExportImageDPI',
    aliases: ['DPI']
  });
  fieldsFor(images, access).field({
    name: 'image.ocr.label',
    desc: 'image.ocr.description',
    control: { type: 'toggle' },
    path: 'pdfExportImageOCR',
    fromStorage: Boolean,
    refresh: () => refresh(false),
    aliases: ['OCR', 'Tesseract', tr('image.ocrLanguage.label'), en('image.ocrLanguage.label')]
  });
  pathField(images, 'image.tesseractPath', 'pdfExportImageTesseractPath');
  fieldsFor(images, access).field({
    name: 'image.ocrLanguage.label',
    desc: 'image.ocrLanguage.description',
    control: { type: 'text' },
    path: 'pdfExportImageOCRLang',
    fromStorage: (value) => value || '',
    aliases: [],
    visible: () => !!settings.pdfExportImageOCR
  });
  pathField(images, 'image.tesseractDataDir', 'pdfExportImageTessDataDir', true);

  const cite = tree.page('citation.heading'),
    imports = tree.page('import.heading');

  const style = (
    group: Fields,
    key: string,
    format: () => CitationFormat | ExportFormat,
    change: (style?: string) => void
  ) => {
    group.custom(
      key,
      'import.bibliographyStyleDescription',
      (row) => {
        row.descEl.empty();
        configureStyle(app, row, tr(key), format().cslStyle || '', change);
      },
      ['CSL']
    );
  };
  function add(group: Fields, key: string, action: () => void) {
    group.custom(
      key,
      key === 'citation.addButton' ? 'citation.description' : undefined,
      (row) =>
        row.addButton((b) =>
          b
            .setIcon('plus')
            .setTooltip(tr(key))
            .onClick(() => {
              action();
              refresh();
            })
        ),
      key === 'import.addButton' ? [tr('import.customImportFormats'), en('import.customImportFormats')] : []
    );
  }
  function name(group: Fields, get: () => string, save: (name: string) => void, remove: () => void) {
    group.custom('citation.name', undefined, (row) =>
      row
        .addText((t) => t.setValue(get()).onChange(save))
        .addExtraButton((b) =>
          b
            .setIcon('trash-2')
            .setTooltip(tr('citation.deleteButton'))
            .onClick(() => {
              remove();
              refresh();
            })
        )
    );
  }
  add(tree.group(cite, 'add-citation', undefined, 'zt-native-add'), 'citation.addButton', () =>
    actions.addCiteFormat({
      name: 'Format #' + (settings.citeFormats.length + 1),
      format: 'formatted-citation'
    })
  );
  settings.citeFormats.forEach((item, index) => {
    const f = tree.group(cite, 'cite-' + index, undefined, 'zt-native-format');
    const get = () => settings.citeFormats[index];
    const patch = (diff: Partial<CitationFormat>) => {
      actions.updateCiteFormat(index, { ...get(), ...diff });
      return actions.pendingSave;
    };
    name(
      f,
      () => get().name,
      (v) => patch({ name: v }),
      () => actions.removeCiteFormat(index)
    );
    f.field(
      'citation.outputFormat',
      undefined,
      {
        type: 'dropdown',
        options: {
          latex: 'LaTeX',
          biblatex: 'BibLaTeX',
          pandoc: 'Pandoc',
          'formatted-citation': tr('citation.options.formattedCitation'),
          'formatted-bibliography': tr('citation.options.formattedBibliography'),
          template: tr('citation.options.template')
        }
      },
      () => get().format,
      (v) => {
        actions.updateCiteFormat(index, changeOutputFormat(get(), v as Format));
        refresh();
        return actions.pendingSave;
      },
      ['CSL', 'Pandoc', 'BibLaTeX']
    );
    if (item.format === 'template')
      f.custom('citation.template', 'citation.templateDescription', (row) => {
        row.addTextArea((t) => {
          t.inputEl.rows = 4;
          t.setValue(get().template || '').onChange((v) => patch({ template: v }));
        });
        row.descEl.createEl('a', {
          text: ' Nunjucks',
          href: 'https://mozilla.github.io/nunjucks/templating.html#variables'
        });
        row.descEl.createEl('a', {
          text: ' ' + tr('citation.templateHelp'),
          href: 'https://github.com/mgmeyers/obsidian-zotero-integration/blob/main/docs/Templating.md'
        });
      });
    if (['template', 'formatted-citation', 'formatted-bibliography'].includes(item.format))
      style(
        f,
        item.format === 'template' ? 'citation.bibliographyStyle' : 'citation.citationStyle',
        get,
        (v) => patch({ cslStyle: v })
      );
    if (item.format === 'formatted-citation')
      f.field(
        'citation.linkType.label',
        undefined,
        {
          type: 'dropdown',
          options: {
            none: tr('citation.linkType.options.none'),
            'zotero-item': tr('citation.linkType.options.zoteroItem'),
            url: 'URL',
            doi: 'DOI'
          }
        },
        () => getCitationLinkType(get()),
        (v) => {
          const next = { ...get(), citationLinkType: v as CitationLinkType };
          delete next.addZoteroLink;
          actions.updateCiteFormat(index, next);
          return actions.pendingSave;
        },
        ['DOI', 'URL']
      );
    if (item.format === 'latex' || item.format === 'biblatex')
      f.field(
        'citation.command',
        undefined,
        { type: 'text' },
        () => get().command || '',
        (v) => patch({ command: v })
      );
    if (item.format === 'pandoc')
      f.field(
        'citation.brackets',
        undefined,
        { type: 'toggle' },
        () => !!get().brackets,
        (v) => patch({ brackets: v })
      );
  });

  function importGroup(
    group: Fields,
    get: () => ExportFormat,
    save: (v: ExportFormat) => void,
    updateOnly = false,
    remove?: () => void
  ) {
    const patch = (diff: Partial<ExportFormat>) => {
      save({ ...get(), ...diff });
      return actions.pendingSave;
    };
    if (!updateOnly) {
      if (remove)
        name(
          group,
          () => get().name,
          (v) => patch({ name: v }),
          remove
        );
      else
        group.field(
          'import.name',
          undefined,
          { type: 'text' },
          () => get().name,
          (v) => patch({ name: v })
        );
      group.field(
        'import.outputPath',
        'import.outputPathDescription',
        { type: 'text' },
        () => get().outputPathTemplate,
        (v) => patch({ outputPathTemplate: v })
      );
    }
    group.field(
      'import.imageOutputPath',
      'import.imageOutputPathDescription',
      { type: 'text' },
      () => get().imageOutputPathTemplate,
      (v) => patch({ imageOutputPathTemplate: v })
    );
    group.field(
      'import.imageBaseName',
      'import.imageBaseNameDescription',
      { type: 'text' },
      () => get().imageBaseNameTemplate,
      (v) => patch({ imageBaseNameTemplate: v })
    );
    group.custom('import.templateFile', undefined, (row) =>
      row.addSearch((search) => {
        search.setPlaceholder(tr('import.templateFilePlaceholder'));
        new FormatSuggest(app, search, get().templatePath || '', templateSearch(app), (templatePath) =>
          patch({ templatePath })
        );
      })
    );
    for (const key of ['headerTemplatePath', 'annotationTemplatePath', 'footerTemplatePath'] as const) {
      if (get()[key])
        group.custom('import.' + key, undefined, (row) => {
          row.setDesc(get()[key]).addButton((b) =>
            b
              .setWarning()
              .setButtonText(tr('import.removeTemplate'))
              .onClick(() => {
                patch({ [key]: undefined });
                refresh();
              })
          );
        });
    }
    style(group, 'import.bibliographyStyle', get, (v) => patch({ cslStyle: v }));
  }
  const empty = {
    name: 'Import Here',
    outputPathTemplate: '{{citekey}}.md',
    imageOutputPathTemplate: '',
    imageBaseNameTemplate: ''
  };
  const here = tree.group(imports, 'here', undefined, 'zt-native-format');
  here.custom('import.importHereSettings', undefined, () => undefined);
  importGroup(
    here,
    () => settings.importHereFormat ?? empty,
    (v) => set('importHereFormat', v)
  );
  const notes = tree.group(imports, 'update', undefined, 'zt-native-format');
  notes.custom('import.updateItemNoteSettings', 'import.updateItemNoteDescription', () => {});
  importGroup(
    notes,
    () => resolveUpdateLibraryNoteFormat(settings) ?? { ...empty, name: 'Update Item Note' },
    (v) => set('updateLibraryNoteFormat', v),
    true
  );
  add(tree.group(imports, 'add-import', undefined, 'zt-native-add'), 'import.addButton', () =>
    actions.addExportFormat({
      name: 'Import #' + (settings.exportFormats.length + 1),
      outputPathTemplate: '{{citekey}}/',
      imageOutputPathTemplate: '{{citekey}}/',
      imageBaseNameTemplate: 'image'
    })
  );
  settings.exportFormats.forEach((_, i) =>
    importGroup(
      tree.group(imports, 'import-' + i, undefined, 'zt-native-format'),
      () => settings.exportFormats[i],
      (v) => actions.updateExportFormat(i, v),
      false,
      () => actions.removeExportFormat(i)
    )
  );

  const ai = tree.group(tree.page('ai.heading'), 'ai');
  const enabled = () => settings.autoSummarize;
  fieldsFor(ai, access).field({
    name: 'ai.autoTrigger.label',
    desc: 'ai.autoTrigger.description',
    control: { type: 'toggle' },
    path: 'autoSummarize',
    refresh: () => refresh(false),
    aliases: [
      'AI',
      'API',
      tr('ai.prompt.label'),
      tr('ai.modelName.label'),
      en('ai.modelName.label'),
      en('ai.prompt.label')
    ]
  });
  ai.custom(
    'ai.apiKey.label',
    'ai.apiKey.description',
    (row) => {
      const Secret = (
        obsidian as typeof obsidian & {
          SecretComponent?: new (app: App, el: HTMLElement) => obsidian.TextComponent;
        }
      ).SecretComponent;
      if (Secret)
        new Secret(app, row.controlEl)
          .setValue(settings.aiApiKeyId || '')
          .onChange((v) => set('aiApiKeyId', v));
      else row.controlEl.setText('SecretStorage API not available. Please update Obsidian.');
    },
    [],
    enabled
  );
  fieldsFor(ai, access).field({
    name: 'ai.apiUrl.label',
    desc: 'ai.apiUrl.description',
    control: { type: 'text' },
    path: 'aiApiUrl',
    aliases: [],
    visible: enabled
  });
  fieldsFor(ai, access).field({
    name: 'ai.modelName.label',
    desc: 'ai.modelName.description',
    control: { type: 'text', placeholder: tr('ai.modelName.placeholder') },
    path: 'aiModel',
    aliases: [],
    visible: enabled
  });
  fieldsFor(ai, access).field({
    name: 'ai.maxPages.label',
    desc: 'ai.maxPages.description',
    control: { type: 'number' },
    path: 'aiMaxPages',
    aliases: [],
    visible: enabled
  });
  fieldsFor(ai, access).field({
    name: 'ai.maxTextLength.label',
    desc: 'ai.maxTextLength.description',
    control: { type: 'number' },
    path: 'aiMaxText',
    aliases: [],
    visible: enabled
  });
  fieldsFor(ai, access).field({
    name: 'ai.triggerAnchor.label',
    desc: 'ai.triggerAnchor.description',
    control: { type: 'text' },
    path: 'aiSummaryAnchor',
    aliases: [],
    visible: enabled
  });
  fieldsFor(ai, access).field({
    name: 'ai.prompt.label',
    desc: 'ai.prompt.description',
    control: { type: 'textarea', rows: 10 },
    path: 'aiPrompt',
    aliases: [],
    visible: enabled
  });
  return tree;
}
