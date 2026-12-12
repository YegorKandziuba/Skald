// The user guide is one Markdown file per language (packages/shared/guide/<lang>.md), shown in the console,
// in Foundry and later in the README. This turns its small Markdown subset into sections of safe HTML:
// "## " starts a section; inside: paragraphs, "- " lists, "1. " numbered lists, "> " notes, **bold**, `keys`.

export interface GuideSection {
  /** Stable within a language: the section's position, "s0", "s1"… */
  id: string;
  title: string;
  html: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const inline = (s: string) => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/`([^`]+)`/g, '<kbd>$1</kbd>');

function block(lines: string[]): string {
  if (lines.every((l) => l.startsWith('- '))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
  if (lines.every((l) => /^\d+\.\s/.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\.\s/, ''))}</li>`).join('')}</ol>`;
  if (lines.every((l) => l.startsWith('>'))) return `<aside>${inline(lines.map((l) => l.replace(/^>\s?/, '')).join(' '))}</aside>`;
  return `<p>${inline(lines.join(' '))}</p>`;
}

export function parseGuide(md: string): GuideSection[] {
  const sections: GuideSection[] = [];
  for (const chunk of md.replace(/\r\n/g, '\n').split(/^## /m).slice(1)) {
    const [title = '', ...rest] = chunk.split('\n');
    const blocks: string[] = [];
    let current: string[] = [];
    for (const line of rest) {
      if (line.trim() === '') { if (current.length) blocks.push(block(current)); current = []; }
      else current.push(line.trim());
    }
    if (current.length) blocks.push(block(current));
    sections.push({ id: `s${sections.length}`, title: title.trim(), html: blocks.join('') });
  }
  return sections;
}
