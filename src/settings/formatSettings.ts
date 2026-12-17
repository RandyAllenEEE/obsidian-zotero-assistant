import { t } from 'i18next';
import { App, Setting } from 'obsidian';
import { getCitationLinkType } from '../bbt/citationLinks';
import type {
  CitationFormat,
  CitationLinkType,
  ExportFormat,
  Format,
  ZoteroConnectorSettings,
} from '../types';
import { resolveUpdateLibraryNoteFormat } from '../updateLibraryNote';
import { findStyles, FormatSuggest, styleLabel, templateSearch } from './FormatSuggest';
import { createSettingsList } from './settings-list';

interface FormatActions<T> {
  add: (format: T) => T[];
  update: (index: number, format: T) => void;
  remove: (index: number) => T[];
}

function formatList(container: HTMLElement) {
  const list = createSettingsList(container);
  list.addClass('zt-format');
  return list;
}

function textField(
  list: HTMLElement,
  name: string,
  value: string,
  change: (value: string) => void
) {
  return new Setting(list).setName(name).addText((text) => {
    text.inputEl.spellcheck = false;
    text.inputEl.setAttribute('aria-label', name);
    text.setValue(value ?? '').onChange(change);
  });
}

function nameField(
  list: HTMLElement,
  value: string,
  change: (value: string) => void,
  remove?: () => void
) {
  const row = textField(list, t('settings.citation.name'), value, change);
  if (remove) {
    row.addExtraButton((button) =>
      button.setIcon('trash-2').setTooltip(t('settings.citation.deleteButton')).onClick(remove)
    );
  }
}

function styleField(
  app: App,
  list: HTMLElement,
  name: string,
  value: string,
  change: (value?: string) => void
) {
  configureStyle(app, new Setting(list).setName(name), name, value, change);
}

export function configureStyle(app: App, row: Setting, name: string, value: string, change: (value?: string) => void) {
  row.addSearch((search) => {
    search.inputEl.setAttribute('aria-label', name);
    search.setPlaceholder(t('settings.import.bibliographyStylePlaceholder'));
    new FormatSuggest(app, search, styleLabel(value), findStyles, change);
  });
  row.descEl.appendText(t('settings.import.bibliographyStyleDescription') + ' ');
  row.descEl.createEl('a', {
    text: t('settings.import.styleHelp'),
    href: 'https://www.zotero.org/support/styles',
  });
}

export function changeOutputFormat(current: CitationFormat, format: Format): CitationFormat {
  const next = { ...current, format };
  if (format === 'latex' || format === 'biblatex') {
    next.command = format === 'latex' ? 'cite' : 'autocite';
  } else {
    delete next.command;
  }
  if (format === 'template') next.template ??= '';
  else delete next.template;
  if (format !== 'pandoc') delete next.brackets;
  if (format !== 'formatted-citation') {
    delete next.addZoteroLink;
    delete next.citationLinkType;
  }
  return next;
}

function citationFields(
  app: App,
  list: HTMLElement,
  initial: CitationFormat,
  save: (format: CitationFormat) => void,
  remove: () => void
) {
  let format = initial;
  function update(patch: Partial<CitationFormat>) {
    format = { ...format, ...patch };
    save(format);
  }

  nameField(list, format.name, (name) => update({ name }), remove);
  new Setting(list).setName(t('settings.citation.outputFormat')).addDropdown((dropdown) => {
    dropdown
      .addOptions({
        latex: t('settings.citation.options.latex'),
        biblatex: t('settings.citation.options.biblatex'),
        pandoc: t('settings.citation.options.pandoc'),
        'formatted-citation': t('settings.citation.options.formattedCitation'),
        'formatted-bibliography': t('settings.citation.options.formattedBibliography'),
        template: t('settings.citation.options.template'),
      })
      .setValue(format.format)
      .onChange((value) => {
        format = changeOutputFormat(format, value as Format);
        save(format);
        renderOptions();
      });
  });

  // Keep the active dropdown and the other formats mounted when switching output.
  const options = list.createDiv('zt-format-options');
  function renderOptions() {
    options.empty();
    if (format.format === 'template') {
      const row = new Setting(options)
        .setName(t('settings.citation.template'))
        .setDesc(t('settings.citation.templateDescription'))
        .addTextArea((text) => {
          text.inputEl.rows = 4;
          text.setValue(format.template ?? '').onChange((template) => update({ template }));
        });
      row.descEl.appendText(' ');
      row.descEl.createEl('a', {
        text: 'Nunjucks',
        href: 'https://mozilla.github.io/nunjucks/templating.html#variables',
      });
      row.descEl.appendText(' · ');
      row.descEl.createEl('a', {
        text: t('settings.citation.templateHelp'),
        href: 'https://github.com/mgmeyers/obsidian-zotero-integration/blob/main/docs/Templating.md',
      });
    }
    if (['formatted-citation', 'formatted-bibliography', 'template'].includes(format.format)) {
      const label =
        format.format === 'template'
          ? t('settings.citation.bibliographyStyle')
          : t('settings.citation.citationStyle');
      styleField(app, options, label, format.cslStyle ?? '', (cslStyle) => update({ cslStyle }));
    }
    if (format.format === 'formatted-citation') {
      new Setting(options)
        .setName(t('settings.citation.linkType.label'))
        .addDropdown((dropdown) => {
          dropdown
            .addOptions({
              none: t('settings.citation.linkType.options.none'),
              'zotero-item': t('settings.citation.linkType.options.zoteroItem'),
              url: t('settings.citation.linkType.options.url'),
              doi: t('settings.citation.linkType.options.doi'),
            })
            .setValue(getCitationLinkType(format))
            .onChange((value) => {
              format = { ...format, citationLinkType: value as CitationLinkType };
              delete format.addZoteroLink;
              save(format);
            });
        });
    }
    if (format.format === 'latex' || format.format === 'biblatex') {
      textField(options, t('settings.citation.command'), format.command ?? '', (command) =>
        update({ command })
      );
    }
    if (format.format === 'pandoc') {
      new Setting(options).setName(t('settings.citation.brackets')).addToggle((toggle) => {
        toggle.setValue(!!format.brackets).onChange((brackets) => update({ brackets }));
      });
    }
  }
  renderOptions();
}

function importFields(
  app: App,
  list: HTMLElement,
  initial: ExportFormat,
  save: (format: ExportFormat) => void,
  findTemplate: ReturnType<typeof templateSearch>,
  options: { remove?: () => void; updateNote?: boolean } = {}
) {
  let format = initial;
  function update(patch: Partial<ExportFormat>) {
    format = { ...format, ...patch };
    save(format);
  }

  if (!options.updateNote) {
    nameField(list, format.name, (name) => update({ name }), options.remove);
    textField(
      list,
      t('settings.import.outputPath'),
      format.outputPathTemplate,
      (outputPathTemplate) => update({ outputPathTemplate })
    ).setDesc(t('settings.import.outputPathDescription'));
  }
  textField(
    list,
    t('settings.import.imageOutputPath'),
    format.imageOutputPathTemplate,
    (imageOutputPathTemplate) => update({ imageOutputPathTemplate })
  ).setDesc(t('settings.import.imageOutputPathDescription'));
  textField(
    list,
    t('settings.import.imageBaseName'),
    format.imageBaseNameTemplate,
    (imageBaseNameTemplate) => update({ imageBaseNameTemplate })
  ).setDesc(t('settings.import.imageBaseNameDescription'));
  new Setting(list).setName(t('settings.import.templateFile')).addSearch((search) => {
    search.inputEl.setAttribute('aria-label', t('settings.import.templateFile'));
    search.setPlaceholder(t('settings.import.templateFilePlaceholder'));
    new FormatSuggest(app, search, format.templatePath ?? '', findTemplate, (templatePath) =>
      update({ templatePath })
    );
  });

  for (const key of [
    'headerTemplatePath',
    'annotationTemplatePath',
    'footerTemplatePath',
  ] as const) {
    if (!format[key]) continue;
    const row = new Setting(list).setName(t(`settings.import.${key}`)).setDesc(format[key]);
    row.addButton((button) =>
      button
        .setWarning()
        .setButtonText(t('settings.import.removeTemplate'))
        .onClick(() => {
          update({ [key]: undefined });
          row.settingEl.remove();
        })
    );
  }

  styleField(app, list, t('settings.import.bibliographyStyle'), format.cslStyle ?? '', (cslStyle) =>
    update({ cslStyle })
  );
}

function editableFormats<T>(
  container: HTMLElement,
  formats: T[],
  actions: FormatActions<T>,
  header: Setting,
  buttonText: string,
  create: (number: number) => T,
  draw: (list: HTMLElement, format: T, save: (format: T) => void, remove: () => void) => void
) {
  const cards = container.createDiv();
  function render(items: T[]) {
    formats = items;
    cards.empty();
    items.forEach((format, index) => {
      draw(
        formatList(cards),
        format,
        (next) => actions.update(index, next),
        () => render(actions.remove(index))
      );
    });
  }
  header.addButton((button) =>
    button
      .setButtonText(buttonText)
      .setCta()
      .onClick(() => {
        render(actions.add(create(formats.length + 1)));
        cards.querySelector('input')?.select();
      })
  );
  render(formats);
}

export function renderCitationFormats(
  container: HTMLElement,
  app: App,
  formats: CitationFormat[],
  actions: FormatActions<CitationFormat>
) {
  const header = new Setting(container).setHeading().setDesc(t('settings.citation.description'));
  editableFormats<CitationFormat>(
    container,
    formats,
    actions,
    header,
    t('settings.citation.addButton'),
    (number) => ({ name: `Format #${number}`, format: 'formatted-citation' }),
    (list, format, save, remove) => citationFields(app, list, format, save, remove)
  );
}

export function renderImportFormats(
  container: HTMLElement,
  app: App,
  settings: ZoteroConnectorSettings,
  actions: FormatActions<ExportFormat> & {
    saveHere: (format: ExportFormat) => void;
    saveNote: (format: ExportFormat) => void;
  }
) {
  const findTemplate = templateSearch(app);
  const importHere = settings.importHereFormat ?? {
    name: 'Import Here',
    outputPathTemplate: '{{citekey}}.md',
    imageOutputPathTemplate: '',
    imageBaseNameTemplate: '',
  };
  const updateNote = resolveUpdateLibraryNoteFormat(settings) ?? {
    ...importHere,
    name: 'Update Item Note',
  };
  new Setting(container).setHeading().setName(t('settings.import.importHereSettings'));
  importFields(app, formatList(container), importHere, actions.saveHere, findTemplate);
  new Setting(container)
    .setHeading()
    .setName(t('settings.import.updateItemNoteSettings'))
    .setDesc(t('settings.import.updateItemNoteDescription'));
  importFields(app, formatList(container), updateNote, actions.saveNote, findTemplate, {
    updateNote: true,
  });

  const header = new Setting(container)
    .setHeading()
    .setName(t('settings.import.customImportFormats'));
  editableFormats(
    container,
    settings.exportFormats,
    actions,
    header,
    t('settings.import.addButton'),
    (number) => ({
      name: `Import #${number}`,
      outputPathTemplate: '{{citekey}}/',
      imageOutputPathTemplate: '{{citekey}}/',
      imageBaseNameTemplate: 'image',
    }),
    (list, format, save, remove) => importFields(app, list, format, save, findTemplate, { remove })
  );
}
