// The user guide inside Foundry: the same text as on the console, opened from the deck panel and from the
// module's settings ("Инструкция").
import { parseGuide } from '@skald/shared';
import guideRu from '../../shared/guide/ru.md?raw';
import guideEn from '../../shared/guide/en.md?raw';
import { lang } from './i18n.ts';

// In the language of this client's Foundry, which is known only once the game has started.
let parsed: ReturnType<typeof parseGuide> | null = null;
const sections = () => (parsed ??= parseGuide(lang() === 'ru' ? guideRu : guideEn));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let GuideClass: any = null;
let open: any = null;

/** The guide window class (built once Foundry's application classes exist). */
export function guideApp(): any {
  if (GuideClass) return GuideClass;
  const { ApplicationV2 } = foundry.applications.api;
  GuideClass = class SkaldGuide extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: 'skald-guide',
      classes: ['skald-guide'],
      window: { title: 'SKALD.GuideTitle', icon: 'fa-solid fa-book', resizable: true },
      position: { width: 860, height: 680 },
    };

    section = sections()[0]?.id ?? '';

    async _renderHTML() {
      const current = sections().find((s) => s.id === this.section) ?? sections()[0];
      const root = document.createElement('div');
      root.className = 'ad-guide';
      root.innerHTML = `
        <nav class="ad-guide-nav">${sections().map((s) => `<button type="button" data-ad-section="${s.id}" class="${s.id === current?.id ? 'active' : ''}">${esc(s.title)}</button>`).join('')}</nav>
        <article class="ad-guide-text"><h2>${esc(current?.title ?? '')}</h2>${current?.html ?? ''}</article>`;
      root.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ad-section]');
        if (!b) return;
        this.section = b.dataset.adSection!;
        void this.render();
      });
      return root;
    }

    _replaceHTML(result: HTMLElement, content: HTMLElement) {
      content.replaceChildren(result);
      content.querySelector('.ad-guide-text')?.scrollTo({ top: 0 });
    }
  };
  injectGuideStyle();
  return GuideClass;
}

/** The id of the first section whose title has this text (for opening the guide right there). */
export const guideSection = (titlePart: string) => sections().find((s) => s.title.includes(titlePart))?.id;

/** Open the guide, at a section if given (one window: a second call brings it to the front). */
export function openGuide(section?: string) {
  const App = guideApp();
  if (!open || !open.rendered) open = new App();
  if (section) open.section = section;
  void open.render({ force: true });
  open.bringToFront?.();
}

function injectGuideStyle() {
  if (document.getElementById('skald-guide-style')) return;
  const style = document.createElement('style');
  style.id = 'skald-guide-style';
  style.textContent = `
#skald-guide .window-content { padding: 0; overflow: hidden; }
#skald-guide .ad-guide { display: flex; height: 100%; min-height: 0; }
#skald-guide .ad-guide-nav { flex: 0 0 200px; display: flex; flex-direction: column; gap: 2px; padding: 8px; overflow-y: auto; border-right: 1px solid var(--color-border, rgba(255,255,255,.15)); }
#skald-guide .ad-guide-nav button { justify-content: flex-start; text-align: left; height: auto; min-height: 30px; padding: 5px 10px; border: 0; background: none; font-size: 13px; line-height: 1.3; }
#skald-guide .ad-guide-nav button.active { background: rgba(255,255,255,.1); font-weight: 700; }
#skald-guide .ad-guide-text { flex: 1; min-width: 0; overflow-y: auto; padding: 14px 20px 24px; font-size: 14px; line-height: 1.6; }
#skald-guide .ad-guide-text h2 { margin: 0 0 6px; border: 0; font-size: 20px; }
#skald-guide .ad-guide-text p, #skald-guide .ad-guide-text ul, #skald-guide .ad-guide-text ol { margin: 10px 0 0; }
#skald-guide .ad-guide-text ul, #skald-guide .ad-guide-text ol { padding-left: 22px; }
#skald-guide .ad-guide-text li + li { margin-top: 5px; }
#skald-guide .ad-guide-text aside { margin: 10px 0 0; padding: 8px 12px; border: 1px solid rgba(214,162,60,.6); border-radius: 6px; background: rgba(214,162,60,.12); }
#skald-guide .ad-guide-text kbd { display: inline-block; padding: 0 6px; border: 1px solid rgba(255,255,255,.3); border-bottom-width: 2px; border-radius: 4px; background: rgba(0,0,0,.3); font-size: .85em; line-height: 1.6; font-family: inherit; font-weight: 600; }
`;
  document.head.append(style);
}
