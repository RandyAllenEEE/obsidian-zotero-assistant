## What is an export format?

Export formats define how data from Zotero should be exported and converted to markdown in your Obsidian vault.

### Output path

Choose a vault-relative Markdown file path such as `Papers/{{citekey}}.md`. Use **Data explorer** to inspect the fields available to templates. Two different items that resolve to the same output path are skipped. **Update Item Note** uses the active note’s current path, including after a rename.

### Image output path

Choose a separate folder such as `Papers/images/{{citekey}}/` for template imports. An empty path uses the vault root. **Import notes** and **Insert notes into current document** follow the attachment location set in Obsidian. See [how to retry an incomplete import](import-updates.md#embedded-images-and-retries).

### Image base name

The base file name of exported images. Eg. `image` will result in `image-1-x123-y456.jpg` where `1` is the page number and `x123` and `y456` are the x and y coordinates of rectangle annotation on the page. Supports templating. Templates have access to data from the Zotero item and the current attachment.

### Main template

Include `{{markdownNotes}}` for Zotero child notes, including pasted images. Use `annotations` for highlights and rectangles. Use named `persist` blocks for handwritten content that should survive an update.

### Legacy header, annotation, and footer templates

See [Templating](Templating.md).

### Bibliography style

The data exported from Zotero includes a formatted bibliography for the selected items. This setting determines how the bibliography is formatted.
