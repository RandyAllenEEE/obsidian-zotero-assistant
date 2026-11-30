import { execa } from 'execa';
import { Notice } from 'obsidian';
import path from 'path';
import { ensureExecutableSync } from 'src/helpers';

import { LoadingModal } from './LoadingModal';

interface ExtractParams {
  noWrite?: boolean;
  imageOutputPath?: string;
  imageBaseName?: string;
  imageFormat?: string;
  imageDPI?: number;
  imageQuality?: number;
  ignoreBefore?: string;
  attemptOCR?: boolean;
  ocrLang?: string;
  tesseractPath?: string;
  tessDataDir?: string;
}

const paramMap: Record<keyof ExtractParams, string> = {
  noWrite: '-w',
  imageOutputPath: '-o',
  imageBaseName: '-n',
  imageFormat: '-f',
  imageDPI: '-d',
  imageQuality: '-q',
  ignoreBefore: '-b',
  attemptOCR: '-e',
  ocrLang: '-l',
  tesseractPath: '--tesseract-path',
  tessDataDir: '--tess-data-dir',
};

export async function extractAnnotations(
  input: string,
  params: ExtractParams,
  executablePath: string
) {
  const modal = new LoadingModal(app, 'Extracting annotations...');
  modal.open();

  const args = [input];

  Object.keys(params).forEach((k) => {
    const val = params[k as keyof ExtractParams];

    if (val === '' || val === undefined) return '';

    const key = paramMap[k as keyof ExtractParams];

    if (typeof val === 'boolean') {
      if (val) {
        args.push(key);
      }
    } else {
      args.push(key);
      if (typeof val === 'string' && val.startsWith('-')) {
        args.push(`"${val}"`);
      } else {
        args.push(val.toString());
      }
    }
  });

  try {
    const isExecutable = ensureExecutableSync(executablePath);

    if (!isExecutable) {
      new Notice(`Error: PDF utility is not executable`, 10000);
      return [];
    }

    const result = await execa(executablePath, args);
    if (result.stderr.toLowerCase().includes('password')) {
      new Notice(
        `Error opening ${path.basename(input)}: PDF is password protected`,
        10000
      );
      return [];
    }

    // The PDF parser can emit diagnostics while still producing annotations.
    let annotations: unknown;
    try {
      annotations = JSON.parse(result.stdout);
    } catch {
      throw new Error(result.stderr.trim() || 'PDF utility returned invalid JSON');
    }

    if (!Array.isArray(annotations)) {
      throw new Error(result.stderr.trim() || 'PDF utility did not return an annotation list');
    }

    return annotations;
  } catch (e) {
    if (e.message.toLowerCase().includes('password')) {
      new Notice(
        `Error opening ${path.basename(input)}: PDF is password protected`,
        10000
      );
      return [];
    } else if (e.message.toLowerCase().includes('type3')) {
      new Notice(`Error processing annotations: ${e.message}`, 10000);
      return [];
    }

    console.error(e);
    new Notice(`Error processing PDF: ${e.message}`, 10000);
    throw e;
  } finally {
    modal.close();
  }
}
