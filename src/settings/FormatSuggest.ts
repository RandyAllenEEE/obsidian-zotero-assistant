import Fuse from 'fuse.js';
import { AbstractInputSuggest, App, SearchComponent, TFile } from 'obsidian';
import { cslList, cslListRaw } from './cslList';

interface Choice {
  label: string;
  value: string;
}

export function styleLabel(value: string) {
  return cslListRaw.find((style) => style.value === value)?.label ?? value;
}

export function findStyles(query: string): Choice[] {
  if (!query) return [];
  const matches = cslList.search(query, { limit: 30 }).map((result) => result.item);
  // Zotero can have locally installed styles outside the bundled CSL list.
  if (!matches.some((style) => style.value === query || style.label === query)) {
    matches.push({ label: query, value: query });
  }
  return matches;
}

export function templateSearch(app: App) {
  let files: Fuse<TFile>;
  return (query: string): Choice[] => {
    if (!query) return [];
    files ??= new Fuse(app.vault.getMarkdownFiles(), { keys: ['basename', 'path'] });
    return files.search(query, { limit: 30 }).map(({ item }) => ({
      label: item.path,
      value: item.path,
    }));
  };
}

/** Search text is a draft. Only choosing a result or explicitly clearing it changes the format. */
export class FormatSuggest extends AbstractInputSuggest<Choice> {
  constructor(
    app: App,
    private search: SearchComponent,
    private selected: string,
    private find: (query: string) => Choice[],
    private commit: (value?: string) => void
  ) {
    super(app, search.inputEl);
    const input = search.inputEl;
    this.display(selected);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('blur', () => this.display(this.selected));
    const clear = () => {
      this.display('');
      this.commit(undefined);
      this.close();
    };
    search.clearButtonEl.addEventListener('click', clear);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing && !input.value) {
        event.preventDefault();
        clear();
      }
    });
    // Obsidian handles Escape on keydown to dismiss the suggestion popover.
    input.addEventListener('keyup', (event) => {
      if (event.key === 'Escape') this.display(this.selected);
    });
  }

  private display(label: string) {
    this.selected = label;
    this.search.setValue(label);
    this.search.inputEl.title = label;
  }

  getSuggestions(query: string) {
    return this.find(query.trim());
  }

  renderSuggestion(choice: Choice, el: HTMLElement) {
    el.setText(choice.label);
  }

  selectSuggestion(choice: Choice) {
    this.display(choice.label);
    this.close();
    this.commit(choice.value);
  }
}
