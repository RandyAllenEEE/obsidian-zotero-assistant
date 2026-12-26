import type { App } from 'obsidian';
import type ZoteroConnector from '../main';
import { SearchableTab } from '../searchable-settings';
import { zoteroSettings } from './zoteroSettings';

export class ZoteroConnectorSettingsTab extends SearchableTab {
  constructor(app: App, private owner: ZoteroConnector) {
    super(app, owner);
  }

  protected defineSettings() {
    return zoteroSettings(this.app, this.owner, structure => this.refreshSettings(structure));
  }
}
