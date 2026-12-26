import { t } from 'i18next';
import { App, Setting } from 'obsidian';
import { getCitationLinkType } from '../bbt/citationLinks';
import type {
  CitationFormat,
  CitationLinkType,
  ExportFormat,
  Format,
} from '../types';
import { findStyles, FormatSuggest, styleLabel, templateSearch } from './FormatSuggest';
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

export function citationFields(
  app: App,
  list: HTMLElement,
  initial: CitationFormat,
  save: (format: CitationFormat) => void
) {
  let format = initial;
  function update(patch: Partial<CitationFormat>) {
    format = { ...format, ...patch };
    save(format);
  }

  textField(list, t('settings.citation.name'), format.name, (name) => update({ name }));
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

export function importFields(
  app: App,
  list: HTMLElement,
  initial: ExportFormat,
  save: (format: ExportFormat) => void,
  findTemplate: ReturnType<typeof templateSearch>,
  updateNote = false
) {
  let format = initial;
  function update(patch: Partial<ExportFormat>) {
    format = { ...format, ...patch };
    save(format);
  }

  if (!updateNote) {
    textField(list, t('settings.import.name'), format.name, (name) => update({ name }));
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
        .setDestructive()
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
