// Exposes a tiny, safe API to the console page: a native folder picker, opening links in the browser and updating the app.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { AppUpdate } from '@skald/shared';

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  pickFolder: (title: string, defaultPath?: string) => ipcRenderer.invoke('desktop:pickFolder', title, defaultPath) as Promise<string | null>,
  openExternal: (url: string) => ipcRenderer.invoke('desktop:openExternal', url) as Promise<void>,
  openFolder: (kind: 'data' | 'logs' | 'backups' | 'themes' | 'languages') => ipcRenderer.invoke('desktop:openFolder', kind) as Promise<void>,
  setLang: (lang: 'ru' | 'en') => ipcRenderer.invoke('desktop:setLang', lang) as Promise<void>,
  update: {
    get: () => ipcRenderer.invoke('desktop:update:get') as Promise<AppUpdate>,
    check: () => ipcRenderer.invoke('desktop:update:check') as Promise<AppUpdate>,
    download: () => ipcRenderer.invoke('desktop:update:download') as Promise<AppUpdate>,
    install: () => ipcRenderer.invoke('desktop:update:install') as Promise<boolean>,
    onChange: (cb: (u: AppUpdate) => void) => {
      const listener = (_e: IpcRendererEvent, u: AppUpdate) => cb(u);
      ipcRenderer.on('desktop:update', listener);
      return () => { ipcRenderer.removeListener('desktop:update', listener); };
    },
  },
});
