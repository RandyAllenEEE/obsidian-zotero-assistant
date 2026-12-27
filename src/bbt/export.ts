import { existsSync, promises as fs } from 'fs';
import { Notice, moment, normalizePath } from 'obsidian';
import path from 'path';

import { getExePath, getVaultRoot } from '../helpers';
import {
  getFirstPdfAttachment,
  localPathToFileUri,
} from '../fileLinks';
import { isFirstImport as determineIsFirstImport } from '../frontmatter';
import {
  DatabaseWithPort,
  ExportToMarkdownParams,
  RenderCiteTemplateParams,
  ZoteroConnectorSettings,
} from '../types';
import { summarizePdf } from '../ai/ZoteroAutoSummarize';
import { applyBasicTemplates } from './basicTemplates/applyBasicTemplates';
import { CiteKey, getCiteKeyFromAny, getCiteKeys } from './cayw';
import { noteMarkdown } from './exportNotes';
import { ImagePlan } from './attachmentPath';
import { checkOwner, frontmatter, importPath, ImportReport, managedNote, message, renderedPath, snapshot, Target, writeNote } from './importTarget';
import { extractAnnotations } from './extractAnnotations';
import {
  getColorCategory,
  getLocalURI,
  sanitizeFilePath,
  sanitizeTitle,
} from './helpers';
import {
  getAttachmentsFromCiteKey,
  getBibFromCiteKey,
  getCollectionFromCiteKey,
  getIssueDateFromCiteKey,
  getItemJSONFromCiteKeys,
  getItemJSONFromRelations,
} from './jsonRPC';
import { PersistExtension, renderTemplate } from './template.env';
import {
  appendExportDate,
  getExistingAnnotations,
  getLastExport,
  getTemplates,
  removeStartingSlash,
  wrapAnnotationTemplate,
} from './template.helpers';

async function processNote(
  citeKey: CiteKey,
  note: any,
  importDate: moment.Moment,
  database: DatabaseWithPort,
  cslStyle?: string,
  skipRelations = false
) {
  if (note.note) note.note = await noteMarkdown(note);
  if (note.dateAdded) {
    note.dateAdded = moment(note.dateAdded);
  }
  if (note.dateModified) {
    note.dateModified = moment(note.dateModified);
  }
  if (note.uri) note.desktopURI = getLocalURI('select', note.uri);
  if (skipRelations || !citeKey) {
    note.relations = [];
    return;
  }
  note.relations = await getRelations(
    note,
    citeKey.library,
    importDate,
    database,
    cslStyle
  );
}

function processAttachment(attachment: any) {
  if (attachment.dateAdded) {
    attachment.dateAdded = moment(attachment.dateAdded);
  }

  if (attachment.dateModified) {
    attachment.dateModified = moment(attachment.dateModified);
  }

  if (attachment.uri) {
    attachment.itemKey = attachment.uri.split('/').pop();
    attachment.desktopURI =
      attachment.select || getLocalURI('select', attachment.uri);

    if (attachment.path?.endsWith('.pdf')) {
      attachment.pdfURI = getLocalURI('open-pdf', attachment.uri);
    }
  }
}

function processAnnotation(
  annotation: any,
  attachment: any,
  imageRelativePath: any
) {
  annotation.date = moment(annotation.date);
  annotation.attachment = attachment;
  annotation.source = 'pdf';

  if (annotation.imagePath) {
    annotation.imageBaseName = path.basename(annotation.imagePath);
    annotation.imageExtension = path.extname(annotation.imagePath).slice(1);
    annotation.imageRelativePath = normalizePath(
      path.join(imageRelativePath, annotation.imageBaseName)
    );
  }

  if (attachment.uri && attachment.path?.toLowerCase().endsWith('.pdf')) {
    annotation.desktopURI = getLocalURI('open-pdf', attachment.uri, {
      page: annotation.pageLabel,
    });
  }
}

export function convertNativeAnnotation(
  annotation: any,
  attachment: any,
  imageOutputPath: string,
  imageRelativePath: string,
  imageBaseName: string
) {
  const annot: Record<string, any> = {
    date: moment(annotation.dateModified),
    attachment,
    id: annotation.key,
    type: annotation.annotationType,
    color: annotation.annotationColor,
    colorCategory: annotation.annotationColor ? getColorCategory(annotation.annotationColor) : undefined,
    source: 'zotero',
  };

  const position = annotation.annotationPosition;
  if (Number.isInteger(position?.pageIndex) && position.pageIndex >= 0) annot.page = position.pageIndex + 1;
  const rect = position?.rects?.[0];
  if (Number.isFinite(rect?.[0]) && Number.isFinite(rect?.[1])) {
    [annot.x, annot.y] = rect;
  }
  if (attachment.path?.toLowerCase().endsWith('.pdf') && attachment.uri) {
    annot.pageLabel = annotation.annotationPageLabel ?? annot.page;
    annot.desktopURI = getLocalURI('open-pdf', attachment.uri, {
      ...(annot.pageLabel != null ? { page: String(annot.pageLabel) } : {}), annotation: annotation.key,
    });
  }

  if (annotation.annotationText) {
    annot.annotatedText = annotation.annotationText;
  }

  if (annotation.annotationComment) {
    annot.comment = annotation.annotationComment;
  }

  if (annotation.annotationImagePath) {
    const parsed = path.parse(annotation.annotationImagePath);

    const location = annot.page != null && annot.x != null
      ? [annot.page, 'x' + Math.round(annot.x), 'y' + Math.round(annot.y)].join('-')
      : annotation.key || 'annotation';
    annot.imageBaseName = imageBaseName + '-' + location + parsed.ext;
    annot.imageRelativePath = normalizePath(path.posix.join(imageRelativePath, annot.imageBaseName));
    annot.imageExtension = parsed.ext.slice(1);
    annot.imagePath = path.join(imageOutputPath, annot.imageBaseName);
  }

  if (annotation.tags?.length) {
    annot.tags = annotation.tags;
    annot.allTags = annotation.tags.map((t: any) => t.tag).join(', ');
    annot.hashTags = annotation.tags
      .map((t: any) => `#${t.tag.replace(/\s+/g, '-')}`)
      .join(', ');
  }

  return annot;
}

function concatAnnotations(annots: Array<Record<string, any>>) {
  const output: Array<Record<string, any>> = [];
  const re = /^\+\s*/;

  annots.forEach((a) => {
    if (typeof a.comment === 'string' && re.test(a.comment)) {
      a.comment = a.comment.replace(re, '');

      const last = output[output.length - 1];

      if (last) {
        last.annotatedText = last.annotatedText
          ? last.annotatedText + '...' + a.annotatedText
          : a.annotatedText;
        last.comment = last.comment
          ? last.comment + '...' + a.comment
          : a.comment;

        return;
      }
    }

    output.push(a);
  });

  return output;
}

async function getRelations(
  item: any,
  libraryID: any,
  importDate: moment.Moment,
  database: DatabaseWithPort,
  cslStyle?: string
) {
  if (item.relations && !Array.isArray(item.relations)) {
    const relations: string[] = [];
    for (const val of Object.values(item.relations)) {
      if (Array.isArray(val)) relations.push(...val);
    }
    item.relations = relations;
  }
  if (!item.relations?.length) return [];

  const relatedItems = await getItemJSONFromRelations(
    libraryID,
    item.relations,
    database
  );

  for (const related of relatedItems) {
    if (getCiteKeyFromAny(related)) {
      await processItem(related, importDate, database, cslStyle, true);
    }
  }

  return relatedItems;
}

async function processItem(
  item: any,
  importDate: moment.Moment,
  database: DatabaseWithPort,
  cslStyle?: string,
  skipRelations?: boolean,
  sanitizeTitles?: boolean
) {
  const citekey = getCiteKeyFromAny(item);
  item.attachments ??= [];
  item.notes ??= [];
  if (sanitizeTitles && item.title) {
    item.title = sanitizeTitle(item.title);
  }
  item.importDate = importDate;
  // legacy
  item.exportDate = importDate;
  item.desktopURI =
    item.select || (item.uri && getLocalURI('select', item.uri));

  if (item.accessDate) {
    item.accessDate = moment(item.accessDate);
  }

  if (item.dateAdded) {
    item.dateAdded = moment(item.dateAdded);
  }

  if (item.dateModified) {
    item.dateModified = moment(item.dateModified);
  }

  if (citekey) {
    if (!item.citekey) {
      item.citekey = citekey.key;
    }

    if (!item.citationKey) {
      item.citationKey = citekey.key;
    }

    try {
      item.date = await getIssueDateFromCiteKey(citekey, database);
    } catch {
      // We don't particularly care about this
    }

    try {
      item.collections = await getCollectionFromCiteKey(citekey, database);
    } catch {
      // We don't particularly care about this
    }

    try {
      item.bibliography = await getBibFromCiteKey(citekey, database, cslStyle);
    } catch {
      item.bibliography = 'Error generating bibliography';
    }
  }

  if (item.notes) {
    for (const note of item.notes) {
      await processNote(citekey, note, importDate, database, cslStyle, skipRelations);
    }
  }

  if (item.attachments) {
    for (const attachment of item.attachments) {
      processAttachment(attachment);
    }
  }

  if (skipRelations) item.relations = [];
  else {
    item.relations = await getRelations(
      item,
      item.libraryID,
      importDate,
      database,
      cslStyle
    );
  }
}

function generateHelpfulTemplateError(e: Error, template: string) {
  const message = e.message;

  try {
    if (message) {
      const match = message.match(/\[Line (\d+), Column (\d+)]/);

      if (match) {
        const lines = template.split(/\n/g);
        const line = lines[Number(match[1]) - 1];
        const indicator = ' '.repeat(Number(match[2]) - 1) + '^';

        return `${message}\n\n${line}\n${indicator}`;
      }
    }
  } catch {
    //
  }

  return message;
}

function errorToHelpfulNotification(
  e: Error,
  templatePath: string,
  template: string
) {
  new Notice(
    createFragment((f) => {
      f.createSpan({
        text: `Error parsing template "${templatePath}": `,
      });
      f.createEl('code', {
        text: generateHelpfulTemplateError(e, template),
      });
    }),
    10000
  );
}

function errorToHelpfulError(e: Error, templatePath: string, template: string) {
  return new Error(
    `Error parsing template "${templatePath}": ${generateHelpfulTemplateError(
      e,
      template
    )}`
  );
}

export async function renderTemplates(
  params: ExportToMarkdownParams,
  templateData: Record<any, any>,
  existingAnnotations: string,
  shouldThrow?: boolean,
  recordDate = true
) {
  const { template, headerTemplate, annotationTemplate, footerTemplate } =
    await getTemplates(params);

  if (!template && !headerTemplate && !annotationTemplate && !footerTemplate) {
    throw new Error(
      `No templates found for export ${params.exportFormat.name}`
    );
  }

  let main = '';
  let hasPersist = false;

  if (template) {
    try {
      main = await renderTemplate(
        params.exportFormat.templatePath,
        template,
        templateData
      );
      hasPersist = PersistExtension.hasPersist(main);
    } catch (e) {
      if (shouldThrow) {
        throw errorToHelpfulError(
          e,
          params.exportFormat.templatePath,
          template
        );
      } else {
        errorToHelpfulNotification(
          e,
          params.exportFormat.templatePath,
          template
        );
        return false;
      }
    }

    return hasPersist && recordDate ? appendExportDate(main, templateData.importDate) : main;
  }

  // Legacy templates
  let header = '';
  let annotations = '';
  let footer = '';

  try {
    header = headerTemplate
      ? await renderTemplate(
        params.exportFormat.headerTemplatePath,
        headerTemplate,
        templateData
      )
      : '';
  } catch (e) {
    if (shouldThrow) {
      throw errorToHelpfulError(
        e,
        params.exportFormat.headerTemplatePath,
        headerTemplate
      );
    } else {
      errorToHelpfulNotification(
        e,
        params.exportFormat.headerTemplatePath,
        headerTemplate
      );
      return false;
    }
  }

  try {
    annotations = annotationTemplate
      ? await renderTemplate(
        params.exportFormat.annotationTemplatePath,
        annotationTemplate,
        templateData
      )
      : '';
  } catch (e) {
    if (shouldThrow) {
      throw errorToHelpfulError(
        e,
        params.exportFormat.annotationTemplatePath,
        annotationTemplate
      );
    } else {
      errorToHelpfulNotification(
        e,
        params.exportFormat.annotationTemplatePath,
        annotationTemplate
      );
      return false;
    }
  }

  try {
    footer = footerTemplate
      ? await renderTemplate(
        params.exportFormat.footerTemplatePath,
        footerTemplate,
        templateData
      )
      : '';
  } catch (e) {
    if (shouldThrow) {
      throw errorToHelpfulError(
        e,
        params.exportFormat.footerTemplatePath,
        footerTemplate
      );
    } else {
      errorToHelpfulNotification(
        e,
        params.exportFormat.footerTemplatePath,
        footerTemplate
      );
      return false;
    }
  }

  const output: string[] = [];

  if (headerTemplate && header.trim()) {
    output.push(header);
  }

  const haveAnnotations =
    annotationTemplate && (existingAnnotations + annotations).trim();

  if (haveAnnotations) {
    output.push(wrapAnnotationTemplate(existingAnnotations + annotations));
  }

  if (footerTemplate && footer.trim()) {
    output.push(footer);
  }

  return haveAnnotations && recordDate ? appendExportDate(output.join(''), templateData.importDate) : output.join('');
}

export function getATemplatePath({ exportFormat }: ExportToMarkdownParams) {
  return (
    exportFormat.templatePath ||
    exportFormat.headerTemplatePath ||
    exportFormat.annotationTemplatePath ||
    exportFormat.footerTemplatePath ||
    ''
  );
}

async function getAttachmentData(item: any, database: DatabaseWithPort) {
  const result: Record<string, any> = Object.create(null);
  const key = getCiteKeyFromAny(item);
  if (!key) return result;
  const data = await getAttachmentsFromCiteKey(key, database);
  if (!data) throw Error(message('unavailable'));
  for (const file of data) if (file?.path) result[file.path] = file;
  return result;
}

async function getTemplateData(
  markdownPath: string,
  item: any,
  lastImportDate: moment.Moment
) {
  item.annotations = item.attachments.flatMap((file: any) => file.annotations ?? []);
  item.lastImportDate = lastImportDate;
  item.lastExportDate = lastImportDate;
  item.isFirstImport = lastImportDate.valueOf() === 0;

  return await applyBasicTemplates(markdownPath, item);
}

interface Output {
  item: any;
  target: Target;
  notes: any[];
  attachments: { attachment: any; directory: string; base: string }[];
  directory: string;
  conflict?: boolean;
}

async function planOutputs(items: any[], params: ExportToMarkdownParams, date: moment.Moment, report: ImportReport) {
  const outputs = new Map<string, Output>();
  const format = params.exportFormat;
  const source = getATemplatePath(params);
  for (const item of items) {
    if (params.signal?.aborted) break;
    try {
      const notes = (item.notes ?? []).map(n => ({ ...n }));
      await processItem(item, date, params.database, format.cslStyle, false, params.settings.sanitizeTitles);
      const candidates = item.attachments.length ? item.attachments : [null];
      for (const attachment of candidates) {
        const data = await applyBasicTemplates(source, { annotations: [], ...attachment, ...item });
        const render = async (template: string) => template
          ? removeStartingSlash(await renderTemplate(source, template, data)) : '';
        const raw = params.isTargetCurrent ? format.outputPathTemplate : await render(format.outputPathTemplate);
        // Validate before sanitization can collapse a traversal segment.
        const dest = params.isTargetCurrent ? importPath(raw, true)
          : renderedPath(raw, true);
        const id = dest.toLowerCase();
        let entry = outputs.get(id);
        if (entry && entry.item !== item) {
          entry.conflict = true;
          throw Error(message('conflict'));
        }
        const directory = renderedPath(await render(format.imageOutputPathTemplate));
        if (directory.toLowerCase() === id) throw Error(message('invalidPath'));
        if (!entry) {
          const target = await snapshot(dest);
          checkOwner(target, item.citekey);
          entry = { item, target, notes, attachments: [], directory };
          outputs.set(id, entry);
        }
        if (attachment) {
          const base = sanitizeFilePath(await render(format.imageBaseNameTemplate) || 'image');
          if (/[\\/]/.test(base) || base === '..') throw Error(message('invalidPath'));
          entry.attachments.push({ attachment, directory, base });
        }
      }
    } catch (error) {
      for (const output of outputs.values()) if (output.item === item) output.conflict = true;
      report.skip(item.citekey || item.citationKey, error);
    }
  }
  return [...outputs.values()];
}

function linkImage(annot: any, dest: string) {
  annot.imageBaseName = path.posix.basename(dest);
  annot.imageRelativePath = dest;
  annot.imagePath = path.join(getVaultRoot(), dest);
  annot.imageExtension = path.extname(dest).slice(1);
}

// pdfannots2json writes its own filenames. Keep these writes outside the
// note's attachment folder so a collision cannot damage an existing image.
async function pdfAnnotations(attachment: any, directory: string, base: string, plan: ImagePlan,
  settings: ZoteroConnectorSettings, executable: string, pluginDir: string) {
  const temp = await fs.mkdtemp(path.join(pluginDir, 'pdf-images-'));
  try {
    const extracted = await extractAnnotations(attachment.path, {
      imageBaseName: base,
      imageDPI: settings.pdfExportImageDPI,
      imageFormat: settings.pdfExportImageFormat,
      imageOutputPath: temp,
      imageQuality: settings.pdfExportImageQuality,
      attemptOCR: settings.pdfExportImageOCR,
      ocrLang: settings.pdfExportImageOCRLang,
      tesseractPath: settings.pdfExportImageTesseractPath,
      tessDataDir: settings.pdfExportImageTessDataDir,
    }, executable);
    for (const e of extracted) {
      processAnnotation(e, attachment, directory);
      if (!e.imagePath) continue;
      const source = path.resolve(temp, e.imagePath);
      if (path.dirname(source) !== path.resolve(temp)) throw Error(message('invalidPath'));
      const id = [attachment.itemKey, e.id || e.page, e.x, e.y].filter(v => v != null).join('-');
      linkImage(e, await plan.add(source, e.imageBaseName, id, directory));
    }
    return extracted;
  } finally {
    // Delete only files created by this invocation, never follow directories.
    for (const name of await fs.readdir(temp)) await fs.unlink(path.join(temp, name));
    await fs.rmdir(temp);
  }
}

async function prepareOutput(output: Output, params: ExportToMarkdownParams, plan: ImagePlan,
  executable: string, pluginDir: string) {
  const { item, attachments, notes, directory } = output;
  const { database, settings, signal } = params;
  const requiresAttachments = attachments.length || notes.some(n => /data-annotation=/.test(n.note));
  const data = requiresAttachments ? await getAttachmentData(item, database) : {};
  const images = new Map<string, string>();
  for (const file of Object.values(data)) {
    for (const a of file.annotations ?? []) {
      if (a.annotationImagePath) images.set(a.key, a.annotationImagePath);
    }
  }
  const renderedNotes = [];
  for (const [index, note] of notes.entries()) {
    if (signal?.aborted) throw Error(message('conflict'));
    const markdown = await noteMarkdown(note, { plan, annotations: images, database, directory });
    renderedNotes.push({ ...item.notes[index], note: markdown });
  }

  const files = [];
  for (const { attachment: original, directory: folder, base } of attachments) {
    const attachment = { ...original };
    files.push(attachment);
    const native = [];
    for (const a of data[attachment.path]?.annotations ?? []) {
      if (signal?.aborted) throw Error(message('conflict'));
      const annot = convertNativeAnnotation(a, attachment, path.join(getVaultRoot(), folder), folder, base);
      if (a.annotationImagePath || a.annotationType === 'image') {
        try {
          const id = [item.libraryID, attachment.itemKey, a.key].join('-');
          const dest = await plan.add(a.annotationImagePath, annot.imageBaseName, id, folder);
          linkImage(annot, dest);
        } catch {
          plan.missing = true;
          delete annot.imagePath;
          delete annot.imageRelativePath;
          delete annot.imageBaseName;
        }
      }
      native.push(annot);
    }
    const annots = settings.shouldConcat ? concatAnnotations(native) : native;
    if (executable && attachment.path?.toLowerCase().endsWith('.pdf')) {
      const extra = await pdfAnnotations(attachment, folder, base, plan, settings, executable, pluginDir);
      annots.push(...(settings.shouldConcat ? concatAnnotations(extra) : extra));
    }
    attachment.annotations = annots;
  }
  return { ...item, attachments: files, notes: renderedNotes };
}

export async function exportToMarkdown(
  params: ExportToMarkdownParams,
  pdfUtilityDirectory: string,
  explicitCiteKeys?: CiteKey[]
): Promise<string[]> {
  const date = moment();
  const { database, settings, signal } = params;
  const keys = explicitCiteKeys ?? await getCiteKeys(database);
  if (!explicitCiteKeys) params.onPickerClosed?.();
  if (signal?.aborted || !keys.length) return [];
  const items = await getItemJSONFromCiteKeys(keys, database);
  const report = new ImportReport();
  const outputs = await planOutputs(items, params, date, report);
  const exe = getExePath(pdfUtilityDirectory, settings.exeOverridePath);
  const executable = existsSync(exe) ? exe : null;
  const completed: string[] = [];
  for (const output of outputs) {
    if (signal?.aborted) break;
    const { target } = output;
    const valid = () => !signal?.aborted && (!params.isTargetCurrent || params.isTargetCurrent(target.path));
    try {
      if (output.conflict) throw Error(message('conflict'));
      const images = new ImagePlan(target.path, signal);
      const item = await prepareOutput(output, params, images, executable, pdfUtilityDirectory);
      if (target.file && images.missing) throw Error(message('missingImage'));
      const previous = getLastExport(target.content);
      const lastImport = previous.isValid() ? previous : moment(0);
      const data = await getTemplateData(target.path, item, lastImport);
      const fields = target.file ? frontmatter(target.content).fields : undefined;
      const first = determineIsFirstImport(app, target.file, fields);
      const context = PersistExtension.prepareTemplateData(data, target.content);
      // An incomplete first import must not advance the incremental filter.
      const rendered = await renderTemplates(
        params, { ...context, _repairing: fields?.latest_import_time === null },
        getExistingAnnotations(target.content), true, !images.missing
      );
      if (!rendered || !rendered.trim()) throw Error(message('blank'));
      const pdf = getFirstPdfAttachment(item.attachments);
      const pdfUrl = typeof pdf?.path === 'string' ? localPathToFileUri(pdf.path) : null;
      const content = managedNote(rendered, item.citekey, pdfUrl, images.missing ? null : date.toISOString(true));
      const file = await images.commit(() => writeNote(target, content, valid), valid);
      if (images.missing) {
        report.incomplete(target.path);
        continue;
      }
      completed.push(target.path);
      if (first && settings.autoSummarize && !signal?.aborted) {
        void summarizePdf(app, file, settings, pdfUrl, 'automatic', signal);
      }
    } catch (error) {
      report.skip(target.path, error);
    }
  }
  if (!signal?.aborted) report.show();
  return completed;
}

export async function renderCiteTemplate(params: RenderCiteTemplateParams) {
  const importDate = moment();
  const { database, format } = params;
  const citeKeys = await getCiteKeys(database);

  if (!citeKeys.length) return null;

  let itemData: any[];
  try {
    itemData = await getItemJSONFromCiteKeys(citeKeys, database);
  } catch (e) {
    return null;
  }

  if (itemData.length === 0) {
    return null;
  }

  const output: string[] = [];

  for (const item of itemData) {
    await processItem(item, importDate, database, format.cslStyle);

    const attachments = (item.attachments as any[]) || [];
    const firstAnnots = item.attachments.find(
      (a: any) => a.annotations?.length
    );

    const templateData = {
      attachment: firstAnnots || attachments[0] || null,
      ...item,
    };

    output.push(await renderTemplate('', format.template, templateData));
  }

  return output.join(' ');
}

function getAStyle(settings: ZoteroConnectorSettings) {
  const exportStyle = settings.exportFormats.find((f) => !!f.cslStyle);

  if (exportStyle) {
    return exportStyle.cslStyle;
  }

  const citeStyle = settings.citeFormats.find((f) => !!f.cslStyle);

  if (citeStyle) {
    return citeStyle.cslStyle;
  }
}

export async function dataExplorerPrompt(
  settings: ZoteroConnectorSettings,
  pdfUtilityDirectory: string,
  onPickerClosed?: () => void
) {
  const database = { database: settings.database, port: settings.port };
  const citeKeys = await getCiteKeys(database);
  onPickerClosed?.();
  const executablePath = getExePath(pdfUtilityDirectory, settings.exeOverridePath);
  const canExtract = existsSync(executablePath);

  if (!citeKeys.length) return null;

  let itemData: any;
  try {
    itemData = await getItemJSONFromCiteKeys(citeKeys, database);
  } catch (e) {
    return null;
  }

  const importDate = moment();
  const style = getAStyle(settings);
  const vaultRoot = getVaultRoot();

  for (const item of itemData) {
    await processItem(item, importDate, database, style);

    const attachments = item.attachments;
    const attachmentData = await getAttachmentData(item, database);

    for (const attachment of attachments) {
      const attachmentPath = attachment.path;
      let annots: any[] = [];

      attachmentData[attachmentPath]?.annotations?.forEach((annot: any) => {
        annots.push(
          convertNativeAnnotation(
            annot,
            attachment,
            path.join(vaultRoot, 'output_path'),
            'base_name',
            'output_path'
          )
        );
      });

      if (settings.shouldConcat && annots.length) {
        annots = concatAnnotations(annots);
      }

      if (attachmentPath?.endsWith('.pdf') && canExtract) {
        try {
          let extracted = await extractAnnotations(
            attachmentPath,
            {
              noWrite: true,
              imageBaseName: 'base_name',
              imageDPI: settings.pdfExportImageDPI,
              imageFormat: settings.pdfExportImageFormat,
              imageOutputPath: path.join(vaultRoot, 'output_path'),
              imageQuality: settings.pdfExportImageQuality,
              attemptOCR: settings.pdfExportImageOCR,
              ocrLang: settings.pdfExportImageOCRLang,
              tesseractPath: settings.pdfExportImageTesseractPath,
              tessDataDir: settings.pdfExportImageTessDataDir,
            },
            executablePath
          );

          for (const e of extracted) {
            processAnnotation(e, attachment, 'output_path');
          }

          if (settings.shouldConcat && extracted.length) {
            extracted = concatAnnotations(extracted);
          }

          annots.push(...extracted);
        } catch (e) {
          return false;
        }
      }

      if (annots.length) {
        attachment.annotations = annots;
      }
    }
  }

  await Promise.all(
    itemData.map(async (data: any) => {
      await getTemplateData('', data, moment(0));
    })
  );

  return itemData;
}
