/**
 * @jest-environment jsdom
 */
import type { App, SearchComponent } from 'obsidian';
import { changeOutputFormat } from './formatSettings';
import { findStyles, FormatSuggest, styleLabel, templateSearch } from './FormatSuggest';

jest.mock('obsidian', () => ({
  AbstractInputSuggest: class {
    close() {}
  },
}), { virtual: true });

describe('native format search', () => {
  it('displays CSL titles while storing their IDs, including custom styles', () => {
    expect(styleLabel('elsevier-harvard-without-titles')).toBe('Elsevier - Harvard (without titles)');
    expect(findStyles('IEEE')[0]).toEqual({ label: 'IEEE', value: 'ieee' });
    expect(findStyles('IEEE').filter(choice => choice.label === 'IEEE')).toHaveLength(1);
    expect(styleLabel('my-private-style')).toBe('my-private-style');
    expect(findStyles('my-private-style')).toContainEqual({
      label: 'my-private-style', value: 'my-private-style',
    });
  });

  it('disambiguates identical template names and only indexes the vault once', () => {
    const getMarkdownFiles = jest.fn(() => [
      { basename: '文献模板', path: 'A/文献模板.md' },
      { basename: '文献模板', path: 'B/文献模板.md' },
    ]);
    const find = templateSearch({ vault: { getMarkdownFiles } } as unknown as App);
    expect(find('')).toEqual([]);
    expect(getMarkdownFiles).not.toHaveBeenCalled();
    expect(find('文献模板').map(choice => choice.value).sort()).toEqual(['A/文献模板.md', 'B/文献模板.md']);
    expect(find('B/文献模板.md')[0].value).toBe('B/文献模板.md');
    expect(getMarkdownFiles).toHaveBeenCalledTimes(1);
  });

  it('only commits selections and explicit clears, never draft queries', () => {
    const inputEl = document.createElement('input');
    const clearButtonEl = document.createElement('div');
    const search = {
      inputEl, clearButtonEl,
      setValue(value: string) { inputEl.value = value; },
    } as unknown as SearchComponent;
    const commit = jest.fn();
    const picker = new FormatSuggest({} as App, search, 'Local style', findStyles, commit);
    inputEl.value = 'IEEE';
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }));
    expect(inputEl.value).toBe('Local style');
    inputEl.value = 'unfinished';
    inputEl.dispatchEvent(new Event('blur'));
    expect(inputEl.value).toBe('Local style');
    expect(commit).not.toHaveBeenCalled();

    picker.selectSuggestion(picker.getSuggestions(' IEEE ')[0]);
    expect(inputEl.value).toBe('IEEE');
    expect(inputEl.title).toBe('IEEE');
    clearButtonEl.click();
    inputEl.dispatchEvent(new Event('blur'));
    expect(inputEl.value).toBe('');
    expect(commit.mock.calls).toEqual([['ieee'], [undefined]]);
  });
});

describe('citation output controls', () => {
  it('keeps the style but drops citation-only links and resets the command when switching output', () => {
    const citation = {
      name: 'Cite', format: 'formatted-citation' as const, cslStyle: 'ieee',
      citationLinkType: 'doi' as const, addZoteroLink: true,
    };
    const latex = changeOutputFormat(citation, 'latex');
    expect(latex).toEqual({ name: 'Cite', format: 'latex', cslStyle: 'ieee', command: 'cite' });
    expect(citation.citationLinkType).toBe('doi');
    expect(changeOutputFormat(latex, 'biblatex').command).toBe('autocite');
    const template = changeOutputFormat(latex, 'template');
    expect(template.template).toBe('');
    expect(template.command).toBeUndefined();
    expect(changeOutputFormat(template, 'pandoc').template).toBeUndefined();
  });
});
