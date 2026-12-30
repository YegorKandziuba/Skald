// Skald, desktop shell: runs the Companion server inside the app and shows the console in its own window.
// Closing the window keeps the server running in the tray, so the phone console and Foundry stay connected.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { format } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray, type Rectangle } from 'electron';
import { ServerRunner, VERSION, type RunningServer } from '../../server/src/app.ts';
import { createI18n, langFromLocales, type Lang } from '@skald/shared';
import { EN } from './lang.ts';
import { AppUpdater } from './updater.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_NAME = 'Skald';
const APP_TITLE = 'Skald: Foundry Audio Deck';

app.setName(APP_NAME);
// Another data folder, for trying a build next to the one in use (it also gets its own single-instance lock).
if (process.env.SKALD_DATA_DIR) app.setPath('userData', path.resolve(process.env.SKALD_DATA_DIR));
// Windows only (the method does not exist elsewhere): groups the taskbar button and notifications under Skald.
if (process.platform === 'win32') app.setAppUserModelId('ru.kandjx.skald');

// Before the rename the app kept its library and settings in %APPDATA%\Аудио-дека: move that folder over once.
// A file may be briefly held (an antivirus scan, the old app closing), so the move is tried a few times; if it
// still cannot move, the old folder is used where it is. Every step goes to logs/migration.log.
const migrationNotes: string[] = [];
{
  const appData = app.getPath('appData');
  const legacy = path.join(appData, 'Аудио-дека');
  const current = path.join(appData, APP_NAME);
  const legacyLibrary = existsSync(path.join(legacy, 'config.json'));
  const currentLibrary = existsSync(path.join(current, 'config.json'));
  if (legacyLibrary) {
    migrationNotes.push(`старая папка «${legacy}» — библиотека есть; новая «${current}» — ${currentLibrary ? 'библиотека тоже есть, переезд не нужен' : 'библиотеки нет'}`);
  }
  // The old name existed only on Windows.
  if (legacyLibrary && !currentLibrary && process.platform === 'win32') {
    let moved = false;
    for (let attempt = 1; attempt <= 5 && !moved; attempt++) {
      try {
        if (existsSync(current)) rmSync(current, { recursive: true, force: true });
        renameSync(legacy, current);
        moved = true;
        migrationNotes.push(`папка перенесена (попытка ${attempt})`);
      } catch (err) {
        migrationNotes.push(`попытка ${attempt} не удалась: ${(err as NodeJS.ErrnoException).code ?? ''} ${(err as Error).message}`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
      }
    }
    if (!moved) {
      app.setPath('userData', legacy);
      migrationNotes.push(`перенести не удалось — программа работает со старой папкой на месте`);
    }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const userData = app.getPath('userData');
const configFile = path.join(userData, 'config.json');
const windowStateFile = path.join(userData, 'window.json');
const prefsFile = path.join(userData, 'desktop.json');

// A log file per day in the data folder (the last two weeks): the server log and everything the app prints.
const logDir = path.join(userData, 'logs');
mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, `skald-${new Date().toISOString().slice(0, 10)}.log`);
if (migrationNotes.length) {
  try { appendFileSync(path.join(logDir, 'migration.log'), migrationNotes.map((n) => `${new Date().toISOString()} ${n}\n`).join('')); } catch { /* not critical */ }
}
// Logs from before the rename (audio-deck-…) age out with the rest.
for (const f of readdirSync(logDir).filter((x) => /^(?:skald|audio-deck)-\d{4}-\d{2}-\d{2}\.log$/.test(x)).sort((a, b) => a.slice(-14).localeCompare(b.slice(-14))).slice(0, -14)) rmSync(path.join(logDir, f), { force: true });
for (const level of ['log', 'info', 'warn', 'error'] as const) {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    try { appendFileSync(logFile, `${new Date().toISOString()} [${level}] ${format(...args)}\n`); } catch { /* disk full or locked */ }
    original(...args);
  };
}
process.on('uncaughtException', (err) => console.error('Необработанная ошибка:', err));
process.on('unhandledRejection', (err) => console.error('Необработанная ошибка (promise):', err));
console.info(`Skald запускается, версия ${app.getVersion()}`);

// ffmpeg ships next to the app (resources/ffmpeg) when installed; the dev bundle points at ffmpeg-static.
const FFMPEG = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
process.env.SKALD_FFMPEG = app.isPackaged
  ? path.join(process.resourcesPath, 'ffmpeg', FFMPEG)
  : path.resolve(HERE, '../resources', FFMPEG);

function ensureConfig() {
  if (existsSync(configFile)) return;
  mkdirSync(userData, { recursive: true });
  writeFileSync(configFile, JSON.stringify({ port: 30100, sourceDirs: [], foundryDataPath: '', dataDir: 'data' }, null, 2) + '\n', 'utf8');
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let trayHintShown = false;

// Linux panels do not always show tray icons (GNOME needs an extension), so there closing the window asks whether
// to keep working in the background or to quit, and can remember the answer; Ctrl+Q quits at any time.
type CloseChoice = 'background' | 'quit';
interface Prefs { onClose?: CloseChoice; lang?: Lang }
function readPrefs(): Prefs {
  try { return JSON.parse(readFileSync(prefsFile, 'utf8')) as Prefs; } catch { return {}; }
}
function writePrefs(change: Partial<Prefs>) {
  try { writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), ...change })); } catch { /* not important */ }
}
const readCloseChoice = () => readPrefs().onClose;
const writeCloseChoice = (choice: CloseChoice | undefined) => writePrefs({ onClose: choice });

// The language of the tray menu and the dialogs: the one chosen in the console (it tells the app on start),
// before that the system's.
let lang: Lang = readPrefs().lang ?? langFromLocales(app.getPreferredSystemLanguages?.() ?? [app.getLocale()]);
const { tr } = createI18n(() => lang, EN);

function quitApp() {
  quitting = true;
  app.quit();
}

function hideToBackground() {
  win?.hide();
  if (trayHintShown) return;
  trayHintShown = true;
  if (process.platform === 'win32') {
    tray?.displayBalloon({ title: APP_NAME, content: tr('Пульт работает в трее. Телефон и Foundry остаются на связи. Чтобы выйти, нажмите на значок правой кнопкой мыши.'), iconType: 'info' });
  } else if (Notification.isSupported()) {
    new Notification({ title: APP_NAME, body: tr('Пульт работает в фоне. Телефон и Foundry остаются на связи. Чтобы открыть его, запустите Skald ещё раз или нажмите на значок в трее.') }).show();
  }
}

let closeAsking = false;
async function closeOnLinux() {
  if (closeAsking) return;
  const saved = readCloseChoice();
  if (saved === 'quit') return quitApp();
  if (saved === 'background' || !win) return hideToBackground();
  closeAsking = true;
  const { response, checkboxChecked } = await dialog.showMessageBox(win, {
    type: 'question',
    title: APP_NAME,
    message: tr('Закрыть пульт?'),
    detail: tr('Skald работает дальше в фоне. Foundry и телефон остаются на связи. Чтобы вернуть окно, запустите Skald ещё раз. Чтобы выйти полностью, нажмите Ctrl+Q.'),
    buttons: [tr('Работать в фоне'), tr('Выйти'), tr('Отмена')],
    defaultId: 0,
    cancelId: 2,
    checkboxLabel: tr('Запомнить выбор'),
  }).finally(() => { closeAsking = false; });
  if (response === 2) return;
  const choice: CloseChoice = response === 1 ? 'quit' : 'background';
  if (checkboxChecked) writeCloseChoice(choice);
  if (choice === 'quit') quitApp();
  else hideToBackground();
}

const runner = new ServerRunner(
  // The Foundry module of this version travels with the app: the console can put it into a Foundry on this computer.
  { configFile, baseDir: userData, migrationsDir: path.join(HERE, 'drizzle'), webDist: path.join(HERE, 'web'), logFile, moduleDir: path.join(HERE, 'foundry-module') },
  (s) => { updateTray(s); win?.loadURL(consoleUrl(s)); },
);
const updates = new AppUpdater((u) => { if (win && !win.isDestroyed()) win.webContents.send('desktop:update', u); });

const consoleUrl = (s: RunningServer) => `http://localhost:${s.port}/`;
const phoneUrl = (s: RunningServer) => s.lanUrls.find((u) => u.includes('192.168.')) ?? s.lanUrls[0] ?? consoleUrl(s);
const icon = () => nativeImage.createFromPath(path.join(HERE, 'assets', 'icon.png'));

function readWindowState(): Partial<Rectangle> & { maximized?: boolean } {
  try { return JSON.parse(readFileSync(windowStateFile, 'utf8')); } catch { return {}; }
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  try { writeFileSync(windowStateFile, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* not important */ }
}

function createWindow(s: RunningServer) {
  const state = readWindowState();
  win = new BrowserWindow({
    width: state.width ?? 1280,
    height: state.height ?? 840,
    x: state.x,
    y: state.y,
    minWidth: 380,
    minHeight: 560,
    title: APP_TITLE,
    icon: icon(),
    backgroundColor: '#0f141a',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  if (state.maximized) win.maximize();
  win.once('ready-to-show', () => win?.show());
  win.on('resize', saveWindowState);
  win.on('move', saveWindowState);
  win.on('close', (e) => {
    saveWindowState();
    if (quitting) return;
    e.preventDefault();
    if (process.platform === 'linux') void closeOnLinux();
    else hideToBackground();
  });
  // Links out of the console open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win?.webContents.toggleDevTools();
    if (input.type === 'keyDown' && input.key === 'F5') win?.webContents.reload();
    if (process.platform === 'linux' && input.type === 'keyDown' && input.control && input.code === 'KeyQ') quitApp(); // by key position: works in any layout
  });
  void win.loadURL(consoleUrl(s));
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

let lastServer: RunningServer | null = null;
function updateTray(s: RunningServer) {
  lastServer = s;
  const phone = phoneUrl(s);
  tray?.setToolTip(`${APP_NAME} ${VERSION}\n${tr`Телефон: ${phone}`}`);
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: tr('Открыть пульт'), click: showWindow },
    { label: tr`Адрес для телефона: ${phone}`, click: () => clipboard.writeText(phone), toolTip: tr('Скопировать') },
    { type: 'separator' },
    { label: tr('Папка настроек и базы'), click: () => void shell.openPath(userData) },
    { label: tr('Папка логов'), click: () => void shell.openPath(logDir) },
    { label: tr('Перезапустить сервер'), click: () => void runner.restart() },
    ...(process.platform === 'linux' ? [{
      label: tr('Спрашивать при закрытии окна'),
      type: 'checkbox' as const,
      checked: !readCloseChoice(),
      click: (item: Electron.MenuItem) => writeCloseChoice(item.checked ? undefined : 'background'),
    }] : []),
    { type: 'separator' },
    { label: tr('Выход'), click: quitApp },
  ]));
}

ipcMain.handle('desktop:pickFolder', async (_e, title: string, defaultPath?: string) => {
  const options: Electron.OpenDialogOptions = { title, defaultPath, properties: ['openDirectory'] };
  const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return res.canceled ? null : res.filePaths[0] ?? null;
});
ipcMain.handle('desktop:openFolder', (_e, kind: string) => {
  // Themes and languages sit in the data folder the server uses (see AddonStore).
  const dataDir = lastServer?.cfg.dataDirAbs ?? path.join(userData, 'data');
  const dirs: Record<string, string> = {
    data: userData, logs: logDir, backups: path.join(userData, 'data', 'backups'),
    themes: path.join(dataDir, 'themes'), languages: path.join(dataDir, 'languages'),
  };
  const dir = dirs[kind];
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  return shell.openPath(dir).then(() => undefined);
});
ipcMain.handle('desktop:setLang', (_e, next: unknown) => {
  if ((next !== 'ru' && next !== 'en') || next === lang) return;
  lang = next;
  writePrefs({ lang });
  if (lastServer) updateTray(lastServer);
});
ipcMain.handle('desktop:openExternal', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) return shell.openExternal(url);
});
ipcMain.handle('desktop:update:get', () => updates.state);
ipcMain.handle('desktop:update:check', () => updates.check());
ipcMain.handle('desktop:update:download', () => { updates.download(); return updates.state; });
ipcMain.handle('desktop:update:install', async () => {
  if (updates.state.phase !== 'ready') return false;
  console.info(`Обновление: закрываюсь и ставлю версию ${'version' in updates.state ? updates.state.version : '?'}`);
  // The server stops properly first (the library database closes), then the installer takes over.
  quitting = true;
  await runner.stop();
  if (updates.install()) return true;
  quitting = false;
  const s = await runner.start();
  updateTray(s);
  return false;
});

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { /* stay in the tray */ });

app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(null);
  ensureConfig();
  let s: RunningServer;
  try {
    s = await runner.start();
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    const busy = /EADDRINUSE/.test(msg);
    dialog.showErrorBox(APP_NAME, busy
      ? tr('Порт пульта занят. Возможно, Skald уже работает. Закройте другую программу. Потом запустите Skald снова.')
      : tr`Не удалось запустить сервер:\n${msg}`);
    app.exit(1);
    return;
  }
  // Windows draws tray icons at 16 px, Linux panels at about 22–24 px.
  const traySize = process.platform === 'win32' ? 16 : 24;
  tray = new Tray(icon().resize({ width: traySize, height: traySize }));
  tray.on('click', showWindow);
  updateTray(s);
  createWindow(s);
});

app.on('will-quit', (e) => {
  if (!runner.current) return;
  e.preventDefault();
  void runner.stop().finally(() => app.exit(0));
});
