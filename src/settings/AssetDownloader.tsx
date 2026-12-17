import { Notice, requestUrl } from 'obsidian';
import os from 'os';
import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  checkEXEVersion,
  doesEXEExist,
  getExePath,
} from 'src/helpers';
import { ZoteroConnectorSettings } from 'src/types';

import { Icon } from './Icon';
import { SettingItem } from './SettingItem';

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

export function AssetDownloader(props: {
  settings: ZoteroConnectorSettings;
  pdfUtilityDirectory: string;
  updateSetting: (key: keyof ZoteroConnectorSettings, value: any) => void;
}) {
  const { t } = useTranslation();
  const { pdfUtilityDirectory } = props;
  const [isUpToDate, setIsUpToDate] = React.useState<boolean | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [exists, setExists] = React.useState(false);

  // Commit edits to plugin state immediately. Its save queue owns the only timer.
  const [overridePath, setOverridePath] = React.useState(props.settings.exeOverridePath || '');
  const setOverridePathLocal = (path: string) => {
    setOverridePath(path);
    props.updateSetting('exeOverridePath', path);
  };
  React.useEffect(() => {
    setOverridePath(props.settings.exeOverridePath || '');
  }, [props.settings.exeOverridePath]);

  React.useEffect(() => {
    const pathExists = doesEXEExist(pdfUtilityDirectory, overridePath);
    setExists(pathExists);

    if (pathExists) {
      checkEXEVersion(pdfUtilityDirectory, overridePath)
        .then((version) => {
          setIsUpToDate(`v${currentVersion}` === version);
        })
        .catch(() => {});
    }
  }, [overridePath, pdfUtilityDirectory]);

  const handleDownload = React.useCallback(() => {
    setIsLoading(true);

    downloadAndExtract(pdfUtilityDirectory).then((success) => {
      setIsLoading(false);

      if (success) {
        setIsUpToDate(true);
        setExists(true);
      }
    });
  }, [pdfUtilityDirectory]);

  const desc = t('settings.pdf.description');

  const overrideDesc = (
    <>
      {t('settings.pdf.pathOverride.description')}{' '}
      <a
        className="zt-pdf-download-link"
        href="https://github.com/mgmeyers/pdfannots2json/releases"
        target="_blank"
        rel="noreferrer"
      >
        {t('settings.pdf.pathOverride.download')}
      </a>
    </>
  );

  const Override = (
    <SettingItem
      name={t('settings.pdf.pathOverride.label')}
      description={overrideDesc}
    >
      <input
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOverridePathLocal((e.target as HTMLInputElement).value)}
        type="text"
        spellCheck={false}
        value={overridePath}
      />
      <div
        className="clickable-icon setting-editor-extra-setting-button"
        aria-label={t('settings.pdf.pathOverride.browse')}
        onClick={() => {
          const path = require('electron').remote.dialog.showOpenDialogSync({
            properties: ['openFile'],
          });

          if (path && path.length) {
            setOverridePathLocal(path[0]);
          }
        }}
      >
        <Icon name="lucide-folder-open" />
      </div>
    </SettingItem>
  );

  if (exists && isUpToDate) {
    return (
      <>
        <SettingItem name={t('settings.pdf.heading')} description={desc}>
          <div className="zt-asset-success">
            <div className="zt-asset-success__icon">
              <Icon name="check-small" />
            </div>
            <div className="zt-asset-success__message">
              {t('settings.pdf.upToDate')}
            </div>
          </div>
        </SettingItem>
        {Override}
      </>
    );
  }

  const descFrag = (
    <>
      {desc}{' '}
      {exists && (
        <strong className="mod-warning">
          {t('settings.pdf.needsUpdate')}
        </strong>
      )}
    </>
  );

  return (
    <>
      <SettingItem name={t('settings.pdf.heading')} description={descFrag}>
        {!overridePath && (
          <button disabled={isLoading} onClick={handleDownload}>
            {isLoading ? t('settings.messages.downloading') : t('settings.buttons.download')}
          </button>
        )}
      </SettingItem>
      {Override}
    </>
  );
}
