import { observe } from '../utils/settings/lifecycle';
import { fieldsFor } from '../utils/settings/fields';
import { SettingsAccess } from '../utils/settings/access';
import { App, Notice } from 'obsidian';
import which from 'which';
import i18n from '../i18n/config';
import type ZoteroConnector from '../main';
import type { ZoteroConnectorSettings as Settings } from '../types';
import { Fields, SettingsTree } from '../searchable-settings';
import { checkEXEVersion, doesEXEExist } from '../helpers';
import { currentVersion, downloadAndExtract } from './AssetDownloader';
import { addFormatLists } from './formatLists';

const tr = (key: string) => i18n.t('settings.' + key);
const en = (key: string) => i18n.t('settings.' + key, { lng: 'en' });

export function zoteroSettings(
  app: App,
  plugin: ZoteroConnector,
  refresh: (structure?: boolean) => void
) {
  const { settings, pdfUtilityDirectory: pdfDir } = plugin;
  const tree = new SettingsTree(tr, en);
  const access = new SettingsAccess(
    () => settings,
    () => plugin.saveSettings(150),
    { optional: ['port', 'pdfExportImageOCR', 'pdfExportImageOCRLang', 'shouldConcat'] }
  );
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    settings[key] = value;
    const pending = plugin.saveSettings(150);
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
    control: { type: 'number', placeholder: tr('general.portNumber.placeholder'), min: 1, max: 65535, step: 1 },
    validate: value => Number.isSafeInteger(value) && value >= 1 && value <= 65535,
    validationMessage: tr("validation.port"),
    path: 'port',
    fromStorage: (value) => Number(value) || 0,
    toStorage: String,
    aliases: [],
    visible: () => settings.database === 'Custom'
  });
  fieldsFor(main, access).field({
    name: 'general.noteImportLocation.label',
    desc: 'general.noteImportLocation.description',
    control: { type: 'folder', placeholder: tr('general.noteImportLocation.placeholder') },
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
    control: { type: 'number', min: 0, max: 100, step: 1 },
    validate: value => Number.isSafeInteger(value) && value >= 0 && value <= 100,
    validationMessage: tr("validation.quality"),
    path: 'pdfExportImageQuality'
  });
  fieldsFor(images, access).field({
    name: 'image.dpi.label',
    control: { type: 'number', min: 0, step: 1 },
    validate: value => Number.isSafeInteger(value) && value >= 0,
    validationMessage: tr("validation.nonnegative"),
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

  addFormatLists(tree, plugin, refresh);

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
  ai.field('ai.apiKey.label', 'ai.apiKey.description', { type: 'secret' },
    () => settings.aiApiKeyId || '', value => set('aiApiKeyId', value), ['API'], enabled);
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
    control: { type: 'number', min: 1, step: 1 },
    validate: value => Number.isSafeInteger(value) && value >= 1,
    validationMessage: tr("validation.positive"),
    path: 'aiMaxPages',
    aliases: [],
    visible: enabled
  });
  fieldsFor(ai, access).field({
    name: 'ai.maxTextLength.label',
    desc: 'ai.maxTextLength.description',
    control: { type: 'number', min: 1, step: 1 },
    validate: value => Number.isSafeInteger(value) && value >= 1,
    validationMessage: tr("validation.positive"),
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
