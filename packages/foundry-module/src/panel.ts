// The game master's small deck panel in the Playlists sidebar: what plays on each deck, and the basic live
// buttons. Without the deck app it still shows what this client plays and can silence everyone, so music
// left over from an earlier session never plays on with no way to stop it.
import { DECKS, deckPosition, liveDeck, otherDeck, xfadeNow, type ConsoleCommand, type DeckId, type DeckStatus, type PlaybackView } from '@skald/shared';
import { flagsPage } from './access.ts';
import type { Bridge } from './bridge.ts';
import type { AudioEngine } from './engine.ts';
import { guideSection, openGuide } from './guide.ts';
import { PadsWindow } from './pads.ts';
import { tr } from './i18n.ts';

const COLOR: Record<DeckId, string> = { A: '#6e9bd8', B: '#d49a5e' };
const status = (s: DeckStatus) => ({ idle: tr('пусто'), cued: tr('готова'), playing: tr('играет'), paused: tr('пауза') })[s];
const COLLAPSED_KEY = 'skald.panel.collapsed';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (sec: number | null) => {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const fileName = (src: string) => decodeURIComponent(src.split('/').pop() ?? src).replace(/\.[^.]+$/, '');

function readCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
}

export class DeckPanel {
  readonly el = document.createElement('section');
  #collapsed = readCollapsed();
  /** What was drawn last: the panel is rebuilt only when this changes (positions tick on their own). */
  #drawn = '';
  /** The pads window that slides out from the panel's "Пэды" button. */
  readonly pads: PadsWindow;

  constructor(private readonly bridge: Bridge, private readonly engine: AudioEngine, private readonly consoleUrl: () => string) {
    this.pads = new PadsWindow(bridge, consoleUrl);
    this.pads.onToggle = () => this.render();
    this.el.className = 'skald-panel';
    this.el.addEventListener('click', (e) => this.#onClick(e));
    injectStyle();
    window.setInterval(() => this.#tick(), 1000);
  }

  /** Put the panel under the volume controls of a freshly drawn Playlists sidebar. */
  mount(root: HTMLElement | null | undefined) {
    if (!root) return;
    const anchor = root.querySelector('.global-volume') ?? root.querySelector('.directory-header');
    if (anchor) anchor.after(this.el);
    else root.prepend(this.el);
    this.render(true);
  }

  render(force = false) {
    const html = this.#html();
    if (!force && html === this.#drawn) return;
    this.#drawn = html;
    this.el.classList.toggle('collapsed', this.#collapsed);
    this.el.innerHTML = html;
    this.#tick();
  }

  // ------------------------------------------------------------ drawing

  #html(): string {
    const online = this.bridge.connected;
    const view = this.bridge.view;
    const head = `
      <header class="ad-head" data-ad-action="toggle" title="${this.#collapsed ? tr('Развернуть') : tr('Свернуть')}">
        <i class="fa-solid fa-sliders"></i><strong>Skald</strong>
        <span class="ad-link ${online ? 'ok' : 'off'}">${online ? tr('на связи') : tr('нет связи')}</span>
        <button type="button" class="ad-icon" data-ad-action="guide" data-tooltip="${tr('Инструкция')}" aria-label="${tr('Инструкция')}"><i class="fa-solid fa-book"></i></button>
        <button type="button" class="ad-icon" data-ad-action="console" data-tooltip="${tr('Открыть пульт')}" aria-label="${tr('Открыть пульт')}"><i class="fa-solid fa-arrow-up-right-from-square"></i></button>
        <i class="ad-caret fa-solid ${this.#collapsed ? 'fa-angle-down' : 'fa-angle-up'}"></i>
      </header>`;
    let body: string;
    if (!online) body = this.#offline();
    else if (!view) body = `<p class="ad-note">${tr('Программа Skald старее модуля. Обновите программу, чтобы видеть треки на этой панели.')}</p>`;
    else body = this.#online(view);
    return `${head}<div class="ad-body">${body}</div>`;
  }

  #online(view: PlaybackView): string {
    const now = Date.now() + this.bridge.skew;
    const live = liveDeck(view, xfadeNow(view, now));
    const decks = DECKS.filter((d) => view.decks[d].status !== 'idle').map((d) => {
      const v = view.decks[d];
      const playing = v.status === 'playing';
      const notes = [status(v.status), v.loopRegion ? tr('петля') : '', d === live && view.decks[otherDeck(d)].status === 'playing' ? tr('слышно') : ''].filter(Boolean).join(' · ');
      return `
        <div class="ad-deck ${d === live ? 'live' : ''}" style="--ad-c:${COLOR[d]}">
          <span class="ad-letter">${d}</span>
          <div class="ad-track">
            <div class="ad-title" title="${esc(v.title ?? '')}">${esc(v.title ?? '—')}</div>
            <div class="ad-sub"><span data-ad-pos="${d}"></span> / ${fmt(v.duration)} · ${notes}</div>
            <div class="ad-bar"><i data-ad-bar="${d}"></i></div>
          </div>
          <button type="button" class="ad-icon" data-ad-action="deck" data-deck="${d}" aria-label="${tr`${playing ? tr('Пауза') : tr('Играть')}: дека ${d}`}" data-tooltip="${playing ? tr('Пауза') : tr('Играть')}">
            <i class="fa-solid ${playing ? 'fa-pause' : 'fa-play'}"></i></button>
        </div>`;
    }).join('');

    const layers = view.playing.filter((p) => !p.deck && p.loop);
    const chips = layers.length
      ? `<div class="ad-chips">${layers.map((p) => `<span class="ad-chip" title="${esc(p.title)}">${esc(p.title)}<button type="button" data-ad-action="stop" data-id="${esc(p.id)}" aria-label="${tr`Убрать: ${esc(p.title)}`}" data-tooltip="${tr('Убрать слой')}">×</button></span>`).join('')}</div>`
      : '';

    const q = view.queue;
    const queue = q && !q.finished
      ? `<p class="ad-queue"><i class="fa-solid fa-list-ol"></i> ${tr`«${esc(q.name)}» ${q.index + 1}/${q.total}`}${q.next ? tr` · дальше: ${esc(q.next.title)}` : ''}${q.active ? '' : tr(' · на паузе')}</p>`
      : '';

    const target: DeckId | null = live ? otherDeck(live) : DECKS.find((d) => view.decks[d].status !== 'idle') ?? null;
    const canMix = !!target && view.decks[target].status !== 'idle' && !view.mix.transition;
    const mixLabel = view.mix.transition ? tr`Переход на ${view.mix.transition.to}…` : live && target ? tr`Переход на ${target}` : target ? tr`Запустить ${target}` : tr('Переход');
    const anything = decks || layers.length || view.playing.length;
    const up = this.bridge.uploadStatus;
    const uploading = up && (up.pending || up.active || up.failed)
      ? `<p class="ad-note"><i class="fa-solid fa-cloud-arrow-up"></i> ${up.pending || up.active ? tr`Загружается в Foundry треков: ${up.pending}` : ''}${up.failed ? `${up.pending || up.active ? ' · ' : ''}${tr`не загрузилось: ${up.failed}`}` : ''}</p>`
      : '';

    return `
      ${decks || `<p class="ad-note">${tr('На деках нет музыки. Загрузите трек на пульте.')}</p>`}
      ${queue}${chips}${uploading}
      <div class="ad-actions">
        <button type="button" data-ad-action="transition" ${canMix ? '' : 'disabled'} data-tooltip="${tr('Переход на другую деку, как кнопкой на пульте')}"><i class="fa-solid fa-shuffle"></i>${mixLabel}</button>
        ${q && !q.finished
          ? `<button type="button" data-ad-action="${q.active ? 'next' : 'resume'}" data-tooltip="${q.active ? tr('Следующий трек плейлиста') : tr('Вернуть плейлист на деки')}"><i class="fa-solid fa-forward-step"></i>${q.active ? tr('Дальше') : tr('Продолжить')}</button>`
          : '<span></span>'}
        <button type="button" data-ad-action="fade" ${anything ? '' : 'disabled'} data-tooltip="${tr('Весь звук затихает за 2,5 секунды')}"><i class="fa-solid fa-volume-low"></i>${tr('Плавный стоп')}</button>
        <button type="button" class="ad-danger" data-ad-action="hard" ${anything ? '' : 'disabled'} data-tooltip="${tr('Полная тишина сразу')}"><i class="fa-solid fa-stop"></i>${tr('Стоп')}</button>
        <button type="button" class="ad-pads" data-ad-action="pads" aria-expanded="${this.pads.isOpen}" data-tooltip="${this.pads.isOpen ? tr('Закрыть пэды') : tr('Пэды с пульта в отдельном окне')}">
          <i class="fa-solid fa-table-cells-large"></i>${tr('Пэды')}<i class="fa-solid ${this.pads.isOpen ? 'fa-chevron-down' : 'fa-chevron-up'}"></i></button>
      </div>`;
  }

  #offline(): string {
    const sounds = this.engine.snapshot().sounds;
    const list = sounds.length
      ? `<ul class="ad-list">${sounds.map((s) => {
        const title = this.bridge.titles.get(s.id) ?? fileName(s.src);
        return `<li>${s.deck ? `<span class="ad-letter" style="--ad-c:${COLOR[s.deck]}">${s.deck}</span>` : '<i class="fa-solid fa-wind"></i>'}<span class="ad-title" title="${esc(title)}">${esc(title)}</span></li>`;
      }).join('')}</ul>`
      : '';
    return `
      <p class="ad-note">${sounds.length
        ? tr('Пульт не подключён, но звук ещё играет. Вы можете остановить его здесь для всех игроков.')
        : tr('Пульт не подключён. Запустите программу Skald на этом компьютере. Модуль подключится сам.')}</p>
      ${this.#problem()}
      ${list}
      <button type="button" class="ad-danger ad-wide" data-ad-action="silence" data-tooltip="${tr('Остановить всё, что играет из Skald, у всех в мире')}"><i class="fa-solid fa-volume-xmark"></i>${tr('Остановить звук у всех')}</button>`;
  }

  /** The browser keeps this page from the app: how to let it through. */
  #problem(): string {
    const p = this.bridge.problem;
    if (!p) return '';
    const copy = (text: string) => `<code class="ad-copy" data-ad-action="copy" data-text="${esc(text)}" data-tooltip="${tr('Нажмите, чтобы скопировать')}">${esc(text)}</code>`;
    const more = `<button type="button" class="ad-wide" data-ad-action="guide-http"><i class="fa-solid fa-book"></i> ${tr('Подробная инструкция')}</button>`;
    if (p.kind === 'denied') {
      return `<div class="ad-hint">
        <p><strong>${tr('Браузер не разрешает этому сайту связь с программами на компьютере.')}</strong></p>
        <p>${tr('Нажмите на значок слева от адреса сайта. Откройте настройки сайта. Разрешите доступ к локальной сети (к приложениям на этом устройстве). Потом обновите страницу.')}</p>
        ${more}
      </div>`;
    }
    return `<div class="ad-hint">
      <p><strong>${tr('Браузер закрывает связь Foundry с программой.')}</strong> ${tr('Адрес Foundry начинается с http://. Chrome, Edge и похожие браузеры дают связь с программами на компьютере только сайтам https://.')}</p>
      <p>${tr('Разрешите эту связь один раз в этом браузере:')}</p>
      <ol>
        <li>${tr`Скопируйте ${copy(flagsPage())}. Вставьте его в адресную строку новой вкладки.`}</li>
        <li>${tr`Найдите настройку Insecure origins treated as secure. Вставьте в её поле ${copy(p.origin)}`}</li>
        <li>${tr('Выберите Enabled. Потом нажмите Relaunch внизу страницы (в Edge — Restart).')}</li>
        <li>${tr('Если браузер спросит о доступе к локальной сети, разрешите доступ.')}</li>
      </ol>
      <p>${tr('Самый надёжный способ — открывать Foundry по адресу https://. Игроки ничего не меняют.')}</p>
      ${more}
    </div>`;
  }

  /** Positions and progress bars move every second without rebuilding the panel. */
  #tick() {
    if (!this.el.isConnected) return;
    const view = this.bridge.view;
    if (!this.bridge.connected || !view) { this.render(); return; }
    const now = Date.now() + this.bridge.skew;
    for (const d of DECKS) {
      const v = view.decks[d];
      const pos = deckPosition(v, now);
      const label = this.el.querySelector<HTMLElement>(`[data-ad-pos="${d}"]`);
      if (label) label.textContent = fmt(pos);
      const bar = this.el.querySelector<HTMLElement>(`[data-ad-bar="${d}"]`);
      if (bar) bar.style.width = v.duration ? `${Math.min(100, (pos / v.duration) * 100)}%` : '0%';
    }
    this.render();
  }

  // ------------------------------------------------------------ actions

  #onClick(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-ad-action]');
    if (!el || !this.el.contains(el)) return;
    e.preventDefault();
    e.stopPropagation();
    const view = this.bridge.view;
    const send = (cmd: ConsoleCommand) => this.bridge.command(cmd);
    switch (el.dataset.adAction) {
      case 'toggle':
        this.#collapsed = !this.#collapsed;
        try { localStorage.setItem(COLLAPSED_KEY, this.#collapsed ? '1' : '0'); } catch { /* private mode */ }
        this.render(true);
        return;
      case 'guide':
        openGuide();
        return;
      case 'guide-http':
        openGuide(guideSection('http://'));
        return;
      case 'console':
        window.open(this.consoleUrl(), '_blank', 'noopener');
        return;
      case 'deck': {
        const d = el.dataset.deck as DeckId;
        if (view) send({ type: view.decks[d].status === 'playing' ? 'cmd.deck.pause' : 'cmd.deck.play', deck: d });
        return;
      }
      case 'pads':
        this.pads.toggle(el);
        this.render();
        return;
      case 'transition': send({ type: 'cmd.transition' }); return;
      case 'next': send({ type: 'cmd.queue.next' }); return;
      case 'resume': send({ type: 'cmd.queue.resume' }); return;
      case 'stop': if (el.dataset.id) send({ type: 'cmd.stop', id: el.dataset.id }); return;
      case 'fade': send({ type: 'cmd.fadeOutAll', fadeMs: 2500 }); return;
      case 'hard': send({ type: 'cmd.hardStop' }); return;
      case 'copy':
        if (el.dataset.text) copyText(el.dataset.text);
        return;
      case 'silence':
        this.bridge.dispatch({ op: 'stopAll', fadeMs: 1500 });
        ui.notifications.info(tr('Skald: звук остановлен у всех.'));
        window.setTimeout(() => this.render(true), 1700);
        return;
    }
  }
}

/** Copy text even on an http page, where the clipboard API is off. */
function copyText(text: string) {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (ok) ui.notifications.info(tr`Скопировано: ${text}`);
}

function injectStyle() {
  if (document.getElementById('skald-panel-style')) return;
  const style = document.createElement('style');
  style.id = 'skald-panel-style';
  style.textContent = `
.skald-panel { margin: 4px 6px 6px; border: 1px solid var(--color-border, rgba(255,255,255,.15)); border-radius: 6px; background: rgba(0,0,0,.28); font-size: 13px; }
.skald-panel .ad-head { display: flex; align-items: center; gap: 6px; padding: 5px 6px; cursor: pointer; }
.skald-panel .ad-head strong { flex: 1; }
.skald-panel .ad-link { font-size: 11px; line-height: 16px; padding: 0 7px; border-radius: 999px; border: 1px solid; white-space: nowrap; }
.skald-panel .ad-link.ok { color: #8fdcae; border-color: rgba(79,179,122,.55); background: rgba(79,179,122,.12); }
.skald-panel .ad-link.off { color: #f2aaa2; border-color: rgba(208,87,77,.6); background: rgba(208,87,77,.14); }
.skald-panel .ad-caret { opacity: .7; }
.skald-panel.collapsed .ad-body { display: none; }
.skald-panel .ad-body { display: flex; flex-direction: column; gap: 6px; padding: 0 6px 6px; }
.skald-panel .ad-deck { display: flex; align-items: center; gap: 6px; padding: 4px; border-radius: 4px; border: 1px solid transparent; }
.skald-panel .ad-deck.live { border-color: color-mix(in srgb, var(--ad-c) 70%, transparent); background: color-mix(in srgb, var(--ad-c) 13%, transparent); }
.skald-panel .ad-letter { flex: 0 0 20px; height: 20px; display: grid; place-items: center; border-radius: 4px; font-weight: 700; color: var(--ad-c); background: rgba(0,0,0,.4); }
.skald-panel .ad-track { flex: 1; min-width: 0; }
.skald-panel .ad-title { display: block; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.skald-panel .ad-sub { font-size: 11px; opacity: .75; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skald-panel .ad-bar { height: 3px; margin-top: 3px; border-radius: 2px; overflow: hidden; background: rgba(255,255,255,.12); }
.skald-panel .ad-bar > i { display: block; height: 100%; width: 0; background: var(--ad-c); transition: width .9s linear; }
.skald-panel button { margin: 0; }
.skald-panel button.ad-icon { flex: 0 0 26px; width: 26px; height: 26px; min-height: 0; padding: 0; display: grid; place-items: center; }
.skald-panel .ad-head button.ad-icon { flex-basis: 22px; width: 22px; height: 22px; font-size: 11px; }
.skald-panel .ad-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.skald-panel .ad-actions button, .skald-panel .ad-wide { height: 28px; min-height: 0; padding: 0 6px; font-size: 12px; display: flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap; overflow: hidden; }
/* The pads: the one bright button, under the deck controls, so the stops stay where the hand expects them. */
.skald-panel .ad-actions .ad-pads { grid-column: 1 / -1; height: 34px; margin-top: 4px; font-size: 13px; font-weight: 700; letter-spacing: .02em; color: #1d1508;
  border: 1px solid #f0c66a; background: linear-gradient(180deg, #f3cf7c, #d6a23c); box-shadow: 0 0 0 1px rgba(0,0,0,.35), 0 2px 8px rgba(214,162,60,.25); }
.skald-panel .ad-actions .ad-pads:hover { background: linear-gradient(180deg, #f8da94, #e0ae4a); box-shadow: 0 0 0 1px rgba(0,0,0,.35), 0 2px 12px rgba(214,162,60,.45); }
.skald-panel .ad-actions .ad-pads i:last-child { margin-left: auto; opacity: .7; }
.skald-panel .ad-actions .ad-pads i:first-child { margin-left: auto; }
.skald-panel .ad-danger { color: #f4b0a8; border-color: rgba(208,87,77,.65); background: rgba(208,87,77,.16); }
.skald-panel .ad-note, .skald-panel .ad-queue { margin: 0; font-size: 12px; opacity: .85; }
.skald-panel .ad-hint { margin: 6px 0; padding: 6px 8px; border: 1px solid rgba(214,168,74,.55); border-radius: 5px; background: rgba(214,168,74,.12); font-size: 12px; line-height: 1.4; user-select: text; }
.skald-panel .ad-hint p { margin: 0 0 4px; }
.skald-panel .ad-hint ol { margin: 0 0 4px; padding-left: 18px; }
.skald-panel .ad-hint li { margin-bottom: 3px; }
.skald-panel .ad-copy { cursor: copy; user-select: all; word-break: break-all; padding: 0 3px; border-radius: 3px; background: rgba(0,0,0,.35); }
.skald-panel .ad-queue { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skald-panel .ad-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.skald-panel .ad-chip { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; font-size: 11px; padding: 1px 2px 1px 7px; border-radius: 999px; border: 1px solid rgba(75,122,90,.65); background: rgba(75,122,90,.22); }
.skald-panel .ad-chip button { flex: 0 0 16px; width: 16px; height: 16px; min-height: 0; padding: 0; border: 0; background: none; line-height: 1; }
.skald-panel .ad-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.skald-panel .ad-list li { display: flex; align-items: center; gap: 6px; min-width: 0; }
`;
  document.head.append(style);
}
