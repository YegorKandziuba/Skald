// Example paths for empty fields, in the form of the system the server runs on (it may differ from the browser's:
// the console can be opened from a phone or another computer).
import { useStore } from './store.ts';
import { tr } from './i18n.ts';

export interface ExamplePaths {
  music: string;
  album: string;
  foundryData: string;
  /** What to add to Foundry's user data path to get its Data folder. */
  dataSuffix: string;
}

export function examplePaths(platform: string | undefined): ExamplePaths {
  if (platform === 'linux') {
    return { music: tr('/home/…/Музыка'), album: tr('/home/…/Музыка/Альбом'), foundryData: '/home/…/.local/share/FoundryVTT/Data', dataSuffix: '/Data' };
  }
  if (platform === 'darwin') {
    return { music: '/Users/…/Music', album: tr('/Users/…/Music/Альбом'), foundryData: '/Users/…/Library/Application Support/FoundryVTT/Data', dataSuffix: '/Data' };
  }
  return { music: 'D:\\Music', album: tr('D:\\Music\\Альбом'), foundryData: 'C:\\Users\\…\\AppData\\Local\\FoundryVTT\\Data', dataSuffix: '\\Data' };
}

export const useExamplePaths = () => examplePaths(useStore((s) => s.info?.platform));
