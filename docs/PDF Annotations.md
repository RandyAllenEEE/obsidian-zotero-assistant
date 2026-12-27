# PDF annotations and note images

Zotero-native annotations come from Better BibTeX. Images pasted into Zotero notes are resolved through the Zotero local API and can be imported without a PDF. See [image import and retries](import-updates.md#embedded-images-and-retries).

## When do I need the PDF utility?

The built-in download checks the SHA-256 of the pinned upstream release for
your platform before extracting its executable. Failed downloads and failed
checks leave an existing installation available. You can still select a local
executable in the plugin settings.

Use [pdfannots2json](https://github.com/mgmeyers/pdf-annots2json) for annotations stored inside PDF files. The importer processes extracted images in an isolated folder before copying them to the configured image directory.

The bundled downloader supports these platforms.
- Windows (x64)
- Linux (x64)
- Mac (Intel & Apple Silicon)

Please [file an issue](https://github.com/RandyAllenEEE/obsidian-zotero-assistant/issues) if annotation extraction doesn't work on your platform, or if you encounter any issues with it.

## What annotations are supported?

- Highlights
- Underlines
- Strikethroughs
- Notes
- Rectangles

## How do I export images from PDFs?

Rectangle annotations will be converted to images and saved in the image output directory under **Import Formats**. The screenshot below shows an older layout.

![](Screen%20Shot%202022-03-28%20at%2011.02.59%20AM.png)
