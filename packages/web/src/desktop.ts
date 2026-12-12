// Bridge to the desktop shell (Electron preload). Absent in a phone or desktop browser.
export interface DesktopBridge {
  isDesktop: true;
  pickFolder: (title: string, defaultPath?: string) => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  /** Open one of the app's folders in Explorer (absent in older app versions). */
  openFolder?: (kind: 'data' | 'logs' | 'backups') => Promise<void>;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | undefined = typeof window !== 'undefined' ? window.desktop : undefined;
