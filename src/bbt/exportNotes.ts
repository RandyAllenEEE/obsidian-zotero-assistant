import { Editor, htmlToMarkdown } from 'obsidian';
import path from 'path';
import type { DatabaseWithPort } from '../types';
import { embeddedImage, ImagePlan } from './attachmentPath';
import { getCiteKeys } from './cayw';
import { getLocalURI } from './helpers';
import {
  checkOwner,
  renderedPath,
  ImportReport,
  message,
  snapshot,
  Target,
  writeNote,
} from './importTarget';
import { getAttachmentsFromCiteKey, getItemJSONFromCiteKeys } from './jsonRPC';

export interface NoteImages {
  database: DatabaseWithPort;
  plan: ImagePlan;
  directory?: string;
  annotations: Map<string, string>;
}

function jsonAttribute(value?: string) {
  if (!value) return;
  try {
    return JSON.parse(decodeURIComponent(value));
  } catch {
    try {
      return JSON.parse(value);
    } catch {
      return;
    }
  }
}

function annotationImage(images: NoteImages, key: string) {
  const input = images.annotations.get(key);
  if (!input || !/^[\w-]+$/.test(key)) throw Error(message('missingImage'));
  return images.plan.add(input, key + path.extname(input), key, images.directory);
}

export async function noteMarkdown(note: any, images?: NoteImages) {
  const parsed = new DOMParser().parseFromString(note.note || '', 'text/html');
  const links = new Map<string, string>();
  // Reserve tokens only when they are absent from the source, including
  // text the HTML parser may have decoded from entities.
  const originalText = parsed.body.textContent ?? '';
  let nextImage = 0;
  for (const node of Array.from(
    parsed.querySelectorAll<HTMLElement>('[data-annotation], img[data-attachment-key]')
  )) {
    const data = jsonAttribute(node.dataset.annotation);
    const isImage = node.tagName === 'IMG';
    if (typeof data?.attachmentURI === 'string') {
      const link = parsed.createElement('a');
      link.textContent = 'Go to annotation';
      link.href = getLocalURI('open-pdf', data.attachmentURI, {
        page: data.pageLabel,
        annotation: data.annotationKey,
      });
      if (isImage) node.after(parsed.createElement('br'), link);
      else node.before(link, ' ');
    }
    if (!isImage) continue;

    const key = node.dataset.attachmentKey;
    let dest: string;
    if (images) {
      try {
        if (key) {
          const input = await embeddedImage(images.database, note, key);
          dest = await images.plan.add(
            input,
            key + path.extname(input),
            (note.key || '') + '-' + key,
            images.directory
          );
        } else dest = await annotationImage(images, data?.annotationKey);
      } catch {
        // A pasted image may also reference a native Zotero annotation.
        if (key && data?.annotationKey && images.annotations.has(data.annotationKey)) {
          try {
            dest = await annotationImage(images, data.annotationKey);
          } catch {
            /* missing */
          }
        }
        if (!dest) images.plan.missing = true;
      }
    }
    if (dest) {
      // Protect the vault-relative destination from the HTML converter's URL rewriting.
      let token: string;
      do {
        token = 'ZoteroAssistantImage' + nextImage++ + 'End';
      } while (originalText.includes(token) || note.note.includes(token));
      const url = dest
        .split('/')
        .map((p) => encodeURIComponent(p).replace(/\(/g, '%28').replace(/\)/g, '%29'))
        .join('/');
      links.set(token, '![](' + url + ')');
      node.replaceWith(token);
    } else node.replaceWith(node.getAttribute('alt') || '');
  }
  for (const cite of Array.from(parsed.querySelectorAll<HTMLElement>('[data-citation]'))) {
    const uri = jsonAttribute(cite.dataset.citation)?.citationItems?.[0]?.uris?.[0];
    const span = cite.querySelector('span');
    if (typeof uri !== 'string' || !span?.textContent) continue;
    const link = parsed.createElement('a');
    link.textContent = span.textContent;
    link.href = getLocalURI('select', uri);
    span.replaceChildren(link);
  }
  const html = parsed.body.innerHTML;
  if (!html.trim()) return '';
  return htmlToMarkdown(html).replace(
    /ZoteroAssistantImage\d+End/g,
    (token) => links.get(token) ?? token
  );
}

export function insertNotesIntoCurrentDoc(editor: Editor, notes: string[]) {
  const content = notes.filter((value) => value.trim()).join('\n\n');
  if (content) editor.replaceSelection(content);
}

interface Insertion {
  editor: Editor;
  path: string;
  isCurrent: () => boolean;
}

export async function noteExportPrompt(
  database: DatabaseWithPort,
  folder: string,
  onPickerClosed?: () => void,
  signal?: AbortSignal,
  insert?: Insertion
): Promise<string[]> {
  const keys = await getCiteKeys(database);
  onPickerClosed?.();
  const written: string[] = [];
  if (signal?.aborted || !keys.length) return written;
  const report = new ImportReport();
  const valid = () => !signal?.aborted && (!insert || insert.isCurrent());
  const selected = new Map<string, number>();
  const pathFor = (key: string) =>
    renderedPath([folder === '/' ? '' : folder, key + '.md'].filter(Boolean).join('/'), true);
  const targets = new Map<string, Target>();
  // Capture all file targets before loading note bodies from Zotero.
  if (!insert) {
    for (const entry of keys) {
      try {
        const dest = pathFor(entry.key);
        const id = dest.toLowerCase();
        selected.set(id, (selected.get(id) ?? 0) + 1);
        if (!targets.has(dest)) targets.set(dest, await snapshot(dest));
      } catch (error) {
        report.skip(entry.key, error);
      }
    }
  }
  const items = await getItemJSONFromCiteKeys(keys, database);
  const combined: string[] = [];
  const selectionImages = insert && new ImagePlan(insert.path, signal);
  for (const item of items) {
    if (signal?.aborted) break;
    const key = item.citekey || item.citationKey || item['citation-key'];
    try {
      const dest = insert?.path ?? pathFor(key);
      if (!insert && selected.get(dest.toLowerCase()) !== 1) throw Error(message('conflict'));
      const target = insert ? null : targets.get(dest);
      if (!insert && !target) continue;
      if (target) checkOwner(target, key);
      const plan = selectionImages ?? new ImagePlan(dest, signal);
      plan.missing = false;
      const annotations = new Map<string, string>();
      const notes = item.notes ?? [];
      if (notes.some((n) => /data-annotation=/.test(n.note))) {
        const attachments = await getAttachmentsFromCiteKey({ key, library: item.libraryID }, database);
        for (const a of attachments ?? []) {
          for (const image of a.annotations ?? []) {
            if (image.annotationImagePath) annotations.set(image.key, image.annotationImagePath);
          }
        }
      }
      const parts: string[] = [];
      for (const note of notes) {
        const part = await noteMarkdown(note, { plan, database, annotations });
        if (part.trim()) parts.push(part);
      }
      if (plan.missing && target?.file) throw Error(message('missingImage'));
      if (!parts.length) throw Error(message(plan.missing ? 'missingImage' : 'blank'));
      const content = parts.join('\n\n');
      if (insert) combined.push(content);
      else {
        await plan.commit(() => writeNote(target, content, valid), valid);
        written.push(dest);
      }
      if (plan.missing) report.incomplete(key);
    } catch (error) {
      report.skip(key, error);
    }
  }
  if (insert && combined.length && !signal?.aborted) {
    try {
      await selectionImages.commit(
        async () => insertNotesIntoCurrentDoc(insert.editor, combined),
        valid
      );
    } catch (error) {
      report.skip(insert.path, error);
    }
  }
  if (!signal?.aborted) report.show();
  return written;
}
