import { Notice, requestUrl } from 'obsidian';
import os from 'os';
import { getExePath } from 'src/helpers';
import { currentVersion, getPdfUtilityAsset, installPdfUtility } from './pdfUtilityInstaller';

export { currentVersion };
export const internalVersion = 1;

export async function downloadAndExtract(pdfUtilityDirectory: string) {
  const asset = getPdfUtilityAsset(os.platform(), os.arch());
  if (!asset) return false;

  try {
    const response = await requestUrl({ url: asset.url });
    await installPdfUtility(
      new Uint8Array(response.arrayBuffer),
      asset,
      getExePath(pdfUtilityDirectory)
    );
    return true;
  } catch (error) {
    console.error(error);
    new Notice(
      'Error downloading PDF utility. Check the console for more details.',
      10000
    );
    return false;
  }
}
