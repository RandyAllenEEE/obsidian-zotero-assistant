## 5.0.2

- Display **Zotero助手** in the Chinese Obsidian settings sidebar. English uses **Zotero Assistant**. Existing command IDs, plugin ID and settings are unchanged.
- Import pasted images from Zotero child notes, even without a PDF. Reuse identical attachments and separate conflicting images. Skip an affected existing note when an image is missing and continue the batch.
- Protect edited notes and selections, handle missing or ambiguous citation keys, and recover after Zotero timeouts. Keep IEEE numeric citations intact in Markdown links.
- Ignore stale previews and support manual AI summaries with automatic summaries switched off. A missing endpoint sends no request. Removing a PDF reference prevents a stale cache entry from supplying the old document.
- Update the test-only HTML parser and add regression tests for retries, attachment write failures and localized settings.
- Requires Obsidian 1.13.4 or later. For pasted images, enable Zotero’s local API and sync the files.

## 5.0.1

- Save or cancel citation and import format changes in native dialogs. Commands update only after a successful save. Renaming a format may require reassigning its hotkey.
- Read PDFs in the background without opening a viewer or creating temporary files. Automatic summaries stay quiet on success. Manual requests and errors still show notices.
- Insert the summary only if its placeholder still exists, keeping edits made while the request was running.
- Validate ports, image settings and summary limits before saving.
- Requires Obsidian 1.13.4 or later.

## 5.0.0

- Search citation, import, PDF and AI settings in Obsidian. Image import options are grouped under General.
- Use native citation and import controls while retaining existing templates, custom formats and commands.
- Flush pending edits on close, including PDF tool path changes in the legacy settings page.
- Restore focus after Zotero selection and retain PDF annotations when the parser emits recoverable diagnostics.
- Keep existing settings and minimum Obsidian version (1.11.4). Pending edits are flushed on close. Failed writes show a notice and can be retried without discarding changes in memory.

## 4.2.1

- Make the five existing settings sections individually collapsible.
- Prevent opening settings from changing saved toggle values.
- Shorten and localize PDF utility guidance while retaining downloads and the executable picker.

## 4.2.0
- Linked citations use one Better BibTeX selection and keep locator and citation formatting.
- URL and DOI metadata can be read from the local Zotero API when missing from the selection.
- Older Better BibTeX versions fall back to a plain citation with an upgrade notice.
- Added focused citation compatibility and error handling tests.

## 4.1.1
- **AI Summary: Reliable frontmatter-based PDF path resolution** — PDF path is now stored in frontmatter (`zotero_pdf`) by the plugin on every import, replacing the previous regex-based body scan that required a specific template format. Works regardless of user's template configuration.
- **AI Summary: Auto-trigger on first import only** — AI summary is now triggered automatically only when a note is first imported (when `latest_import_time` frontmatter field is absent). Re-importing or re-opening the same note will not re-trigger, avoiding duplicate API calls.
- **AI Summary: Frontmatter-first PDF path detection** — `summarizePdf` now reads PDF path from `frontmatter.zotero_pdf` first, falling back to legacy regex scan only for backwards compatibility with manually written notes.
- **AI Summary: In-flight deduplication guard** — Added a module-level guard to prevent concurrent `summarizePdf` calls on the same file path.
- **Bug fix: PDF path normalization** — Fixed incorrect `file:///` prefix stripping that would strip too many slashes on Unix paths (e.g. `file:///home/user/test.pdf` was incorrectly becoming `home/user/test.pdf` instead of `/home/user/test.pdf`).
- **Settings: Added `updateLibraryNoteFormat` type** — Fixed missing `ExportFormat` type for `updateLibraryNoteFormat` setting field that was causing TypeScript errors.
- **Settings: Async `getSecret` support** — `getSecret` is now called with `await` first, falling back to sync call if it throws, supporting both older and newer Obsidian API versions.
- **Import: Plugin-managed frontmatter fields** — On every import (new or update), the plugin now automatically writes `citekey`, `latest_import_time`, and `zotero_pdf` to note frontmatter using Obsidian's official `processFrontMatter` API, ensuring these fields are always present regardless of user template configuration.
- **Maintenance: Test coverage** — Added unit tests for `ZoteroAutoSummarize` path normalization, `export-helpers` isFirstImport/PDF URL logic, `template.helpers` date parsing, and `useSettings` toggle/debounce hooks.

806bfbc Add "firstAttachmentLink" template data
f0f9f9c 3.2.0
1b43895 Support epub and snapshot annotations
125bf26 Merge pull request #344 from brchristian/patch-1
7f967e0 Merge pull request #349 from abachant/fix-import-format-settings-327
1fdb5a9 Merge pull request #248 from fguiotte/patch-1
2754d35 Fix spelling of 'Bibliography'
60ec333 Update PDF Annotations.md
1961cad Fix coloCategory Blue
d05ea31 Fix colorCategory Purple
