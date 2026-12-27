import {
  getFrontMatterInfo,
  MarkdownView,
  normalizePath,
  Notice,
  parseYaml,
  stringifyYaml,
  TFile,
} from 'obsidian';

import { normalizeCitekey } from '../frontmatter';
import i18n from '../i18n/config';
import { mkMDDir, sanitizeFilePath } from './helpers';

export const message = (key: string) => i18n.t('notices.' + key);

export function importPath(value: string, markdown = false) {
  const raw = value.replace(/\\/g, '/').trim();
  if (
    raw.startsWith('/') ||
    /[:\0]/.test(raw) ||
    raw.split('/').some((p) => p === '..' || p === '.') ||
    (markdown && !/[^/]+\.md$/i.test(raw))
  )
    throw Error(message('invalidPath'));
  const dest = raw ? normalizePath(raw) : '';
  const root = dest.split('/')[0].toLowerCase();
  if (root && (root === app.vault.configDir?.toLowerCase() || root === '.trash')) {
    throw Error(message('invalidPath'));
  }
  return dest;
}

// Titles may contain colons or question marks. Sanitize those before
// checking the final vault path, but never collapse an explicit "..".
export function renderedPath(value: string, markdown = false) {
  const raw = value.replace(/\\/g, '/').trim();
  if (/^(?:\/|[a-z]:\/)/i.test(raw) || raw.split('/').includes('..') || (markdown && raw.endsWith('/')))
    throw Error(message('invalidPath'));
  return importPath(raw ? sanitizeFilePath(raw) : '', markdown);
}

export interface Target {
  path: string;
  file: TFile | null;
  content: string;
}

export async function snapshot(path: string): Promise<Target> {
  const file = app.vault.getFileByPath(path);
  if (!file && app.vault.getAbstractFileByPath(path)) throw Error(message('conflict'));
  return { path, file, content: file ? await app.vault.read(file) : '' };
}

export function checkTarget(target: Target, valid?: () => boolean) {
  const { file, path, content } = target;
  if (
    valid?.() === false ||
    app.vault.getFileByPath(path) !== file ||
    (file &&
      app.workspace
        .getLeavesOfType('markdown')
        .some(
          ({ view }) =>
            view instanceof MarkdownView &&
            view.file === file &&
            view.getMode() === 'source' &&
            view.editor.getValue().replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n')
        ))
  ) {
    throw Error(message('conflict'));
  }
}

// Render both halves before the single Vault.process operation. A second
// processFrontMatter call could fail after the old note has been replaced.
export function frontmatter(content: string) {
  const info = getFrontMatterInfo(content);
  if (!info.exists && /^---[ \t]*\r?\n/.test(content)) throw Error(message('invalidYaml'));
  const fields = info.exists ? parseYaml(info.frontmatter) ?? {} : {};
  if (Array.isArray(fields) || typeof fields !== 'object') throw Error(message('invalidYaml'));
  return { fields, body: info.exists ? content.slice(info.contentStart) : content };
}

export function managedNote(rendered: string, citekey: string, pdf: string | null, time: string | null) {
  const { fields, body } = frontmatter(rendered);
  const yaml = stringifyYaml({ ...fields, citekey, latest_import_time: time, zotero_pdf: pdf });
  return '---\n' + yaml.trimEnd() + '\n---\n' + body;
}

export function checkOwner(target: Target, key: string) {
  if (!target.file) return;
  const old = normalizeCitekey(frontmatter(target.content).fields.citekey);
  if (old && old !== normalizeCitekey(key)) throw Error(message('conflict'));
}

export async function writeNote(target: Target, content: string, valid?: () => boolean) {
  if (!content.trim()) throw Error(message('blank'));
  checkTarget(target, valid);
  if (target.file) {
    await app.vault.process(target.file, (current) => {
      checkTarget(target, valid);
      if (current !== target.content) throw Error(message('conflict'));
      return content;
    });
    return target.file;
  }
  await mkMDDir(target.path);
  checkTarget(target, valid);
  return app.vault.create(target.path, content);
}

export class ImportReport {
  private skipped: string[] = [];
  private partial: string[] = [];
  skip(name: string, error: Error) {
    this.skipped.push(name + ' — ' + error.message);
  }
  incomplete(name: string) {
    this.partial.push(name);
  }
  show() {
    const lines = [];
    if (this.skipped.length)
      lines.push(message('skipped') + ' (' + this.skipped.length + ')\n' + this.skipped.join('\n'));
    if (this.partial.length) lines.push(message('partial') + '\n' + this.partial.join('\n'));
    if (lines.length) new Notice(lines.join('\n'), 12000);
  }
}
