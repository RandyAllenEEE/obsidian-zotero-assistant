import { App, Editor, MarkdownView } from 'obsidian';

import { getCurrentWindow } from '../helpers';

export function capturePickerFocus(
  app: App,
  editor: Editor | undefined = app.workspace.activeEditor?.editor,
  signal?: AbortSignal
) {
  const content = editor?.getValue?.();
  const selection = JSON.stringify(editor?.listSelections?.());
  const leaf = app.workspace.activeLeaf;
  const view = leaf?.view;
  const file = app.workspace.getActiveFile();
  const editorFile = app.workspace.activeEditor?.file;
  const win = getCurrentWindow(view?.containerEl.ownerDocument.defaultView);

  function windowAvailable(): boolean {
    if (!win) return true;
    try { return win.isDestroyed() === false; }
    catch { return false; }
  }

  const isCurrent = () =>
    !signal?.aborted &&
    app.workspace.activeLeaf === leaf &&
    leaf?.view === view &&
    app.workspace.getActiveFile() === file &&
    (!editor ||
      (app.workspace.activeEditor?.editor === editor &&
        app.workspace.activeEditor.file === editorFile)) &&
    windowAvailable();

  const restore = () => {
    if (!isCurrent()) return;
    if (win) {
      try {
        if (win.isMinimized() || !win.isVisible()) win.show();
        if (!win.isFocused()) win.focus();
        if (!win.webContents.isFocused()) win.webContents.focus();
      } catch {
        // The native window can disappear while the picker is closing.
        return;
      }
    }
    if (!(view instanceof MarkdownView) || view.getMode() === 'source') {
      editor?.focus();
    }
  };

  const canInsert = () => isCurrent() && editor?.getValue?.() === content &&
    JSON.stringify(editor?.listSelections?.()) === selection;
  return { isCurrent, canInsert, restore };
}
