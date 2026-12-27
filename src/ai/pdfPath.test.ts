import { extractLegacyPdfUri, getPdfUri, resolvePdfPath } from './pdfPath';

describe('PDF URI resolution order', () => {
  it('prefers the URI supplied by the current import', () => {
    expect(
      getPdfUri(
        { zotero_pdf: 'file:///C:/frontmatter.pdf' },
        '- **full-text pdf**: [PDF](file:///C:/legacy.pdf)',
        ' file:///C:/current.pdf '
      )
    ).toBe('file:///C:/current.pdf');
  });

  it('reads zotero_pdf from the current frontmatter', () => {
    expect(
      getPdfUri(
        { zotero_pdf: ' file:///C:/frontmatter.pdf ' },
        ''
      )
    ).toBe('file:///C:/frontmatter.pdf');
  });

  it('falls back to legacy body links', () => {
    expect(
      getPdfUri(
        undefined,
        '- **full-text pdf**: [PDF](file:///C:/Paper%20(final).pdf)'
      )
    ).toBe('file:///C:/Paper%20(final).pdf');
  });

  it('returns undefined when no PDF source is available', () => {
    expect(getPdfUri(undefined, 'No PDF link')).toBeUndefined();
  });
});

describe('legacy PDF link parsing', () => {
  it('accepts angle-bracket destinations', () => {
    expect(
      extractLegacyPdfUri(
        '- **full-text pdf**: [PDF](<file:///C:/Paper%20(final).pdf>)'
      )
    ).toBe('file:///C:/Paper%20(final).pdf');
  });

  it('ignores unrelated links', () => {
    expect(extractLegacyPdfUri('[PDF](file:///C:/paper.pdf)')).toBeUndefined();
  });
});

describe('PDF local path resolution', () => {
  it('resolves standard URIs', () => {
    expect(resolvePdfPath('file:///C:/Papers/My%20Paper.pdf')).toBe(
      'C:\\Papers\\My Paper.pdf'
    );
  });

  it('resolves legacy URIs', () => {
    expect(resolvePdfPath('file://C:\\Papers\\My%20Paper.pdf')).toBe(
      'C:\\Papers\\My Paper.pdf'
    );
  });

  it('returns undefined for invalid URIs', () => {
    expect(resolvePdfPath('file://%')).toBeUndefined();
  });
});
