import { execa } from 'execa';
import { Notice } from 'obsidian';

import { extractAnnotations } from '../extractAnnotations';

jest.mock('execa', () => ({ execa: jest.fn() }));
jest.mock('obsidian', () => ({ Notice: jest.fn() }), { virtual: true });
jest.mock('src/helpers', () => ({ ensureExecutableSync: () => true }), { virtual: true });
jest.mock('../LoadingModal', () => ({
  LoadingModal: jest.fn().mockImplementation(() => ({
    open: jest.fn(),
    close: jest.fn(),
  })),
}));

const diagnostic = 'error: expected object number';
const annotations = [{ type: 'highlight', page: 1, annotatedText: 'Test text' }];
const pdfUtility = jest.mocked<
  (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>
>(execa);
const run = () => extractAnnotations('test.pdf', { noWrite: true }, 'pdfannots2json');

beforeEach(() => {
  Object.defineProperty(globalThis, 'app', { configurable: true, value: {} });
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('returns annotations when a successful PDF utility reports a parser diagnostic', async () => {
  pdfUtility.mockResolvedValueOnce({
    stdout: JSON.stringify(annotations),
    stderr: diagnostic,
  });

  await expect(run()).resolves.toEqual(annotations);
  expect(Notice).not.toHaveBeenCalled();
});

it.each(['', 'broken json', '{}'])('rejects unusable output %j despite successful exit', async stdout => {
  pdfUtility.mockResolvedValueOnce({
    stdout,
    stderr: diagnostic,
  });

  await expect(run()).rejects.toThrow(diagnostic);
  expect(Notice).toHaveBeenCalledTimes(1);
});

it('still reports a failed PDF process', async () => {
  const error = new Error('PDF utility exited with code 1');
  pdfUtility.mockRejectedValueOnce(error);

  await expect(run()).rejects.toBe(error);
  expect(Notice).toHaveBeenCalledWith(`Error processing PDF: ${error.message}`, 10000);
});
