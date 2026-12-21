// Bridge to the desktop shell (Electron preload). Absent in a phone or desktop browser.
import type { AppUpdate } from '@skald/shared';

export interface DesktopBridge {
  isDesktop: true;
  pickFolder: (title: string, defaultPath?: string) => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  /** Open one of the app's folders in Explorer (absent in older app versions; themes and languages since 0.16.1). */
  openFolder?: (kind: 'data' | 'logs' | 'backups' | 'themes' | 'languages') => Promise<void>;
  /** The console's language, for the tray menu and the app's dialogs (absent in older app versions). */
  setLang?: (lang: 'ru' | 'en') => Promise<void>;
  /** Updating the app in place (absent before 0.15.4). */
  update?: {
    get: () => Promise<AppUpdate>;
    /** Asks GitHub; answers with the state after the check. */
    check: () => Promise<AppUpdate>;
    download: () => Promise<AppUpdate>;
    /** Closes the app and installs; false when there is nothing downloaded or the installer would not start. */
    install: () => Promise<boolean>;
    /** Every change of the state; returns the unsubscribe. */
    onChange: (cb: (u: AppUpdate) => void) => () => void;
  };
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | undefined = typeof window !== 'undefined' ? window.desktop : undefined;
