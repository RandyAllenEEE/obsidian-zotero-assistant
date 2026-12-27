# Import behavior and upstream review

## Choosing an import command

- **Import notes** exports nonempty Zotero child notes. **Insert notes into current document** replaces the original selection once, only while the document and selection are still current. Both use Obsidian’s attachment preferences. Cancelling a picker or selecting only empty notes leaves existing content alone.
- **Template imports** can create a literature note from metadata alone. Set separate paths for the Markdown file and the image folder. The image folder is vault-relative. Leaving it empty uses the root. The default for new named formats is `{{citekey}}/`.
- **Update Item Note** uses the active file’s `citekey`. Ambiguous matches, conflicts with an existing citekey, duplicate output paths across papers and conflicting edits cause the affected output to be skipped. A combined CSL bibliography requires items from a single library to keep the numbering consistent.

### What survives an update

The template supplies properties. The plugin sets `citekey`, `latest_import_time` and `zotero_pdf`. Unlisted properties from the old file are not merged. Use a named block for handwritten text, for example

```nunjucks
{{markdownNotes}}

{% persist "reading" %}
{% if lastImportDate.valueOf() == 0 %}
## My reading notes
{% endif %}
{% endpersist %}
```

Keep the block name stable. The rendered content of a block is appended to the retained text, so generate static headings only once. Other parts of the note are regenerated.

### Embedded images and retries

Enable the local API in Zotero and sync the embedded files. Zotero Assistant checks the image’s library, parent note, attachment type and local file URL. A pasted image identified by `data-attachment-key` can be imported without a PDF. PDF rectangle annotations use their own extraction route. The external PDF utility, when installed, writes to a separate temporary folder during import. The data explorer does not copy attachments into the vault.

The plugin compares bytes before reusing an existing image at a candidate path. If that path contains another image, the importer tries a name based on the source identity. Conflicting files are never overwritten. Old images and historical links are not migrated. A filename alone cannot establish that an unsynced image matches an existing file.

1. If B in a batch of A, B and C lacks an image, existing B stays unchanged, including its import times and attachments. A and C can still complete.
2. A first import with missing images can save the available text with a warning. For template imports the success time stays empty, the incremental date does not advance and automatic summarization waits.
3. Restore local access, then repeat the import. A successful update can reuse unchanged images. For a manual summary, the current note must contain a PDF reference and the configured placeholder.

### Implementation and verification

Obsidian’s `FileManager.getAvailablePathForAttachment` resolves ordinary attachment locations. The importer uses `Vault.readBinary` and `Vault.createBinary` for vault images, and prepares the YAML and body together with `getFrontMatterInfo`, `parseYaml` and `stringifyYaml`. A single `Vault.process` checks the existing text and writes the revised note. Binary files and Markdown have separate writes. If the note write fails, cleanup only targets new images still matching the bytes created by that import. External Zotero files and the PDF utility require desktop filesystem access.

Machine requests have a 30-second deadline, library exports have two minutes and an interactive picker has ten minutes. A timeout releases the request queue and discards a late response. The plugin does not reopen the picker automatically.

For regression checks, run `npm run check-types`, `npm test -- --runInBand`, `npm run lint`, `npm run build` and `npm run release`. The last command verifies the local build. [Import flow tests](../src/bbt/tests/importFlow.test.ts) exercise a simulated vault and Nunjucks. [Attachment tests](../src/bbt/tests/attachmentPath.test.ts) exercise identity, name collisions and failed writes. [AI tests](../src/ai/ZoteroAutoSummarize.test.ts) use mocked endpoints.

## Upstream review

At the time of review, the reference branch after [3.2.1](https://github.com/community-archive/obsidian-zotero-integration/releases/tag/3.2.1) contained a [funding metadata change](https://github.com/community-archive/obsidian-zotero-integration/commit/2043211d87ff2ca5db31bf587b5024eac9f49171). The following pull requests were open. This fork implements the applicable behavior locally.

| Upstream proposal | Decision in this fork |
| --- | --- |
| [#495 · Empty exports](https://github.com/community-archive/obsidian-zotero-integration/pull/495) | Skip empty ordinary notes and protect the editor selection. |
| [#473 · Embedded images](https://github.com/community-archive/obsidian-zotero-integration/pull/473) | Resolve child note images through the local API, including papers without a PDF. |
| [#456 · Missing coordinates](https://github.com/community-archive/obsidian-zotero-integration/pull/456) | Accept empty rectangles and preserve zero-based first pages. |
| [#476 · Missing citation keys](https://github.com/community-archive/obsidian-zotero-integration/pull/476) | Warn and keep valid selections. Resolve missing library IDs separately. |
| [#496 · Blank lines](https://github.com/community-archive/obsidian-zotero-integration/pull/496) | Keep this fork’s existing whitespace handling and test repeated updates. |
| [#491 · Persistent frontmatter](https://github.com/community-archive/obsidian-zotero-integration/pull/491) | Keep the existing template property rules. No automatic merge of old properties. |
