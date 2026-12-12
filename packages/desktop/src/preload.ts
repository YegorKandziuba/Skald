// Exposes a tiny, safe API to the console page: a native folder picker and opening links in the browser.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  pickFolder: (title: string, defaultPath?: string) => ipcRenderer.invoke('desktop:pickFolder', title, defaultPath) as Promise<string | null>,
  openExternal: (url: string) => ipcRenderer.invoke('desktop:openExternal', url) as Promise<void>,
  openFolder: (kind: 'data' | 'logs' | 'backups') => ipcRenderer.invoke('desktop:openFolder', kind) as Promise<void>,
  setLang: (lang: 'ru' | 'en') => ipcRenderer.invoke('desktop:setLang', lang) as Promise<void>,
});
