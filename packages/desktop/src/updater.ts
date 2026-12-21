// Updating the app in place. electron-updater reads the newest published GitHub release (its latest.yml for
// Windows, latest-linux.yml for Linux; drafts are not seen), downloads the installer only when the game master asks,
// checks it against the release's sha512 and installs it on "Restart". Nothing is checked or downloaded by itself:
// the console asks GitHub once a day (unless that is switched off) and opens this when there is something new.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import updater from 'electron-updater';
import type { AppUpdate, AppUpdateHow, AppUpdatePhase } from '@skald/shared';

const { autoUpdater } = updater;

/** How this copy can be updated (see AppUpdateHow). */
function updateHow(): AppUpdateHow {
  if (!app.isPackaged) return 'none';
  if (process.platform === 'win32') {
    // The NSIS installer leaves its uninstaller next to the program; an unpacked folder has none.
    return existsSync(path.join(path.dirname(process.execPath), `Uninstall ${app.getName()}.exe`)) ? 'silent' : 'installer';
  }
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) return 'silent';
    // electron-builder marks a .deb install with resources/package-type.
    if (existsSync(path.join(process.resourcesPath, 'package-type'))) return 'password';
  }
  return 'none';
}

export class AppUpdater {
  readonly how = updateHow();
  #phase: AppUpdatePhase = { phase: 'idle' };
  #checking: Promise<AppUpdate> | null = null;

  constructor(private readonly onChange: (u: AppUpdate) => void) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    // The release carries the whole installer, not a small web installer that downloads the rest.
    autoUpdater.disableWebInstaller = true;
    autoUpdater.logger = { info: (m) => console.info('[обновление]', m), warn: (m) => console.warn('[обновление]', m), error: (m) => console.error('[обновление]', m), debug: () => {} };
    // For testing: a folder on a local web server with latest.yml and the installer next to it.
    if (process.env.SKALD_UPDATE_FEED) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.SKALD_UPDATE_FEED });
    autoUpdater.on('update-available', (info) => this.#set({ phase: 'available', version: info.version }));
    autoUpdater.on('update-not-available', () => this.#set({ phase: 'latest' }));
    autoUpdater.on('download-progress', (p) => {
      const version = ('version' in this.#phase ? this.#phase.version : undefined) ?? '';
      this.#set({ phase: 'downloading', version, percent: Math.floor(p.percent) });
    });
    autoUpdater.on('update-downloaded', (info) => this.#set({ phase: 'ready', version: info.version }));
  }

  get state(): AppUpdate {
    return { ...this.#phase, current: app.getVersion(), how: this.how };
  }

  #set(phase: AppUpdatePhase) {
    this.#phase = phase;
    this.onChange(this.state);
  }

  #fail(err: unknown) {
    const message = (err as Error)?.message ?? String(err);
    console.error('[обновление] ошибка:', message);
    const version = 'version' in this.#phase ? this.#phase.version : undefined;
    // The first line is enough for the console: electron-updater appends whole HTTP answers.
    this.#set({ phase: 'error', message: message.split('\n')[0]!.slice(0, 300), version });
  }

  /** Asks GitHub for the newest release; while a download runs or is done, just tells the state. */
  check(): Promise<AppUpdate> {
    if (this.how === 'none') return Promise.resolve(this.state);
    if (this.#phase.phase === 'downloading' || this.#phase.phase === 'ready') return Promise.resolve(this.state);
    this.#checking ??= (async () => {
      this.#set({ phase: 'checking' });
      try {
        const r = await autoUpdater.checkForUpdates();
        if (!r?.isUpdateAvailable && this.#phase.phase === 'checking') this.#set({ phase: 'latest' });
      } catch (err) {
        this.#fail(err);
      }
      return this.state;
    })().finally(() => { this.#checking = null; });
    return this.#checking;
  }

  download() {
    const p = this.#phase;
    if (p.phase !== 'available' && !(p.phase === 'error' && p.version)) return;
    this.#set({ phase: 'downloading', version: p.version!, percent: 0 });
    autoUpdater.downloadUpdate().catch((err: unknown) => this.#fail(err));
  }

  /** Closes the app and starts the installer; the new version opens by itself. */
  install(): boolean {
    if (this.#phase.phase !== 'ready') return false;
    // An installed copy updates quietly; an unpacked one shows the installer so the game master sees where it goes.
    autoUpdater.quitAndInstall(this.how !== 'installer', true);
    return true;
  }
}
