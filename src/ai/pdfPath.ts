import { fileUriToLocalPath } from '../fileLinks';
import { FileFrontmatter, getFrontmatterString } from '../frontmatter';

export function extractLegacyPdfUri(fileContent: string): string | undefined {
  const match = fileContent.match(
    /^\s*-\s*\*\*full-text pdf\*\*:\s*(?:\[[^\]]*\])?\(<?(file:\/\/.*?)(?:>)?\)\s*$/im
  );

  const value = match?.[1]?.trim();
  return value || undefined;
}

export function getPdfUri(
  fields: FileFrontmatter | undefined,
  fileContent: string,
  preferredPdfUri?: string | null
): string | undefined {
  const preferred = preferredPdfUri?.trim();
  if (preferred) return preferred;

  return getFrontmatterString(fields, 'zotero_pdf') ?? extractLegacyPdfUri(fileContent);
}

export function resolvePdfPath(pdfUri: string): string | undefined {
  try {
    return fileUriToLocalPath(pdfUri);
  } catch {
    return undefined;
  }
}
