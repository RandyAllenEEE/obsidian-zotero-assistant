import { loadPdfJs, Notice, requestUrl, type App, type TFile } from "obsidian";
import type { ZoteroConnectorSettings } from "../types";
import { smartExtractText, summarizePdf } from "./ZoteroAutoSummarize";

jest.mock("../i18n/config", () => ({t: (key: string) => key}));
jest.mock("obsidian", () => ({ getFrontMatterInfo: () => ({exists:false}), loadPdfJs: jest.fn(), requestUrl: jest.fn(), Notice: jest.fn() }), { virtual: true });

it("loads PDF.js without a vault and releases the worker after the configured pages", async () => {
  const destroy = jest.fn();
  const getPage = jest.fn(async () => ({
    getTextContent: async () => ({ items: [{ str: "abc" }, { str: "def" }] })
  }));
  const getDocument = jest.fn(() => ({ promise: Promise.resolve({ numPages: 5, getPage }), destroy }));
  (loadPdfJs as jest.Mock).mockResolvedValue({ getDocument });
  const result = await smartExtractText(Buffer.from([1, 2]), 2);
  expect(getDocument).toHaveBeenCalledWith({ data: new Uint8Array([1, 2]) });
  expect(result).toBe("abc def\nabc def\n");
  expect(getPage).toHaveBeenCalledTimes(2);
  expect(destroy).toHaveBeenCalledTimes(1);
});

it("releases a failed PDF.js task without opening a file", async () => {
  const destroy = jest.fn();
  (loadPdfJs as jest.Mock).mockResolvedValue({
    getDocument: () => ({ promise: Promise.reject(new Error("invalid PDF")), destroy })
  });
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(await smartExtractText(Buffer.from([]), 2)).toBeNull();
    expect(destroy).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});

jest.mock("fs", () => ({ promises: { readFile: jest.fn(async () => Buffer.from([1])) } }));

describe("automatic and manual summaries", () => {
  const file = { path: "Test.md" } as TFile;
  const opts = { aiApiKeyId: "test-id", aiApiUrl: "https://example.invalid/summary", aiPrompt: "Test" } as ZoteroConnectorSettings;
  const anchor = "%% AI Summary %%";
  const uri = "file:///E:/Test.pdf";
  let note: string;
  const app = {
    vault: {
      getFileByPath: () => file,
      read: () => anchor,
      process: (_file: TFile, edit: (value: string) => string) => { note = edit(note); }
    },
    secretStorage: { getSecret: jest.fn() }
  } as unknown as App;
  beforeEach(() => {
    jest.clearAllMocks();
    note = "New user edit\n" + anchor;
    (app.secretStorage.getSecret as jest.Mock).mockReturnValue("dummy");
    const getPage = async () => ({ getTextContent: async () => ({ items: [{ str: "x".repeat(120) }] }) });
    (loadPdfJs as jest.Mock).mockResolvedValue({ getDocument: () => ({
      promise: Promise.resolve({ numPages: 1, getPage }), destroy: jest.fn()
    }) });
    (requestUrl as jest.Mock).mockResolvedValue({ json: { choices: [{ message: { content: "$$x$$" } }] } });
  });
  it("keeps automatic success silent and preserves edits and TeX dollars", async () => {
    await summarizePdf(app, file, opts, uri, "automatic");
    expect(note).toBe("New user edit\n$$x$$\n\n");
    expect(Notice).not.toHaveBeenCalled();
  });
  it("leaves a removed anchor alone", async () => {
    note = "User removed the anchor";
    await summarizePdf(app, file, opts, uri, "automatic");
    expect(note).toBe("User removed the anchor");
    expect(Notice).not.toHaveBeenCalled();
  });
  it("keeps feedback on manual commands", async () => {
    await summarizePdf(app, file, opts, uri);
    expect(Notice).toHaveBeenCalledTimes(3);
    expect(note).toContain("$$x$$");
  });
  it.each([undefined, "", "  ", "ftp://invalid/"])("never sends credentials to a fallback for %p", async aiApiUrl => {
    await summarizePdf(app, file, { ...opts, aiApiUrl }, uri, "automatic");
    expect(requestUrl).not.toHaveBeenCalled();
    expect(app.secretStorage.getSecret).not.toHaveBeenCalled();
  });
  it("does not send the last cached PDF after its link was removed", async () => {
    const stale = { ...app, metadataCache: {getFileCache: () => ({frontmatter: {zotero_pdf: uri}})} };
    await summarizePdf(stale as unknown as App, file, opts);
    expect(Notice).toHaveBeenCalledWith("notices.aiNoPdf");
    expect(requestUrl).not.toHaveBeenCalled();
    expect(app.secretStorage.getSecret).not.toHaveBeenCalled();
  });
  it("reports a missing placeholder before retrieving the key", async () => {
    const empty = { ...app, vault: { ...app.vault, read: () => "my own notes" } };
    await summarizePdf(empty as unknown as App, file, opts, uri);
    expect(Notice).toHaveBeenCalledWith("notices.aiAnchor");
    expect(app.secretStorage.getSecret).not.toHaveBeenCalled();
    expect(requestUrl).not.toHaveBeenCalled();
  });
  it("reports an unconfigured key for a manual request", async () => {
    await summarizePdf(app, file, {...opts, aiApiKeyId: ""}, uri);
    expect(Notice).toHaveBeenCalledWith("notices.aiKey");
    expect(requestUrl).not.toHaveBeenCalled();
  });
  it("discards the reply if the PDF has changed", async () => {
    note = "- **full-text pdf**: [PDF](file:///E:/New.pdf)\n" + anchor;
    await summarizePdf(app, file, opts, uri, "automatic");
    expect(note).toContain(anchor);
  });
  it("does not write after unloading", async () => {
    const scope = new AbortController();
    (requestUrl as jest.Mock).mockImplementationOnce(async () => {
      scope.abort();
      return {json: {choices: [{message: {content: "late"}}]}};
    });
    await summarizePdf(app, file, opts, uri, "automatic", scope.signal);
    expect(note).toContain(anchor);
  });
  it("reports a missing secret without sending a request", async () => {
    (app.secretStorage.getSecret as jest.Mock).mockReturnValue(null);
    await summarizePdf(app, file, opts, uri, "automatic");
    expect(requestUrl).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledTimes(1);
  });
});
