/** Opens the Plugin Manager. Its window and lists are fetched the first time they are asked for: most projects never need them. */

import type { App } from '../app.ts';
import { settingsDialog } from './dialogs.ts';

export function openPluginManager(app: App): void {
  void import('./pluginManager.ts').then((m) => m.pluginManager(app, () => settingsDialog(app)), () => app.notify('The Plugin Manager could not be loaded. If SandBox was updated while this page was open, save the project and reload the page.', 'warn'));
}
