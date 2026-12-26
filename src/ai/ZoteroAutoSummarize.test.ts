import { loadPdfJs } from "obsidian";
import { smartExtractText } from "./ZoteroAutoSummarize";

jest.mock("obsidian", () => ({ loadPdfJs: jest.fn() }), { virtual: true });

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
