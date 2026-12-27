import type { App } from 'obsidian';
import type ZoteroConnector from '../main';
import i18n from '../i18n/config';
import { SearchableTab } from '../searchable-settings';
import { zoteroSettings } from './zoteroSettings';

export class ZoteroConnectorSettingsTab extends SearchableTab {
  // Obsidian reads the tab's name when addSettingTab registers it.
  // Leave the manifest and command prefix independent of the UI language.
  readonly name = i18n.t('settings.title');

  constructor(app: App, private owner: ZoteroConnector) {
    super(app, owner);
  }

  protected defineSettings() {
    return zoteroSettings(this.app, this.owner, structure => this.refreshSettings(structure));
  }
}
