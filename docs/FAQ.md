# Frequently asked questions

## Why does the sidebar show Zotero助手 while a command says Zotero Assistant?

The settings tab has a localized title. The plugin ID, manifest name and command prefix remain stable. If you change Obsidian’s interface language, reload the plugin. An existing plugin language preference takes precedence.

## Which import command do I need?

- To insert existing Zotero child notes at the selection, choose **Insert notes into current document**.
- To write one file per item with child notes, choose **Import notes**. Empty entries are skipped.
- For a literature note with metadata and PDF annotations, create an [import format](Export%20Settings.md). A template can render a paper with no child notes.
- To update a renamed literature note, use **Update Item Note** in that note. Its `citekey` must identify one item across libraries.

## What if an import fails or produces unexpected results?

1. Start Zotero with Better BibTeX and check the database and port.
2. Use **Data explorer** to check the selected item and preview the format. Confirm that the template exists and the output template ends in `.md`.
3. If bibliography formatting fails, check that the selected CSL style is installed in Zotero. It can differ from the Quick Copy style. Format a combined bibliography from one library at a time.
4. If a note was skipped, check the notice for missing images, a conflicting target or a concurrent edit. Save edits and retry the affected item.

## Why is an image missing?

For a pasted image, enable Zotero’s local API and make sure the file is available locally. Include `{{markdownNotes}}` in your template. For a rectangle stored in the PDF file, check the [PDF utility](PDF%20Annotations.md). For Zotero-native annotations, inspect `annotations` in **Data explorer**. See [recovery steps](import-updates.md#embedded-images-and-retries) before repeating a batch.

## What happens to handwritten content and properties?

Keep personal text in a [named persist block](import-updates.md#what-survives-an-update). Put properties you need in the template. Back up any content outside the retained blocks before changing templates.

## Why did the AI summary skip my note?

Check the complete chat completions URL, model, secret, local PDF link and summary placeholder. A blank endpoint sends no request. Automatic summaries only run on a first complete template import. Use **Trigger AI Summary** for a later manual request.
