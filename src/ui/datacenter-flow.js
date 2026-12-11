// Masuk ke data center: kalau ada kasus unik, penasihat membuka dengan dialog
// dulu, baru dashboard. Isi kasus dan efek pilihannya ada di state/datacenter.js.
import { pickDcCase, recordDcVisit, markDcSeen, applyDcChoice } from '../state/datacenter.js';
import { ADVISORS, portraitUrl } from './advisor-lines.js';

const quote = (html) => `<p>“${html}”</p>`;

function cells(list) {
  return `<dl class="cz-facts">${list
    .map(([k, v, tone, wide]) => `<div${tone ? ` data-tone="${tone}"` : ''}${wide ? ' data-wide' : ''}><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('')}</dl>`;
}

/**
 * @param {{dialog: {open:Function, close:Function, isOpen:()=>boolean},
 *   dashboard: {open:Function, isOpen:()=>boolean},
 *   getGame: () => any, onChange: () => void,
 *   toast: (title:string, body?:string, tone?:string) => void,
 *   goTo: (kind:'ticket'|'node', id:string) => void, sfx?: any}} deps
 */
export function createDataCenterFlow({ dialog, dashboard, getGame, onChange, toast, goTo, sfx }) {
  function follow(go) {
    const [kind, ...rest] = String(go ?? 'dashboard:dashboard').split(':');
    const id = rest.join(':');
    if (kind === 'ticket' || kind === 'node') goTo(kind, id);
    else dashboard.open({ tab: id || 'dashboard' });
  }

  function show(c) {
    const advisor = ADVISORS[c.who];
    const hasEscape = c.choices.some((x) => x.escape);
    dialog.open({
      person: { id: `dc-${c.who}`, display: advisor.name, role: advisor.role },
      portrait: portraitUrl(c.who, c.mood),
      mood: 'neutral',
      tone: c.tone ?? '',
      kicker: c.kicker,
      title: c.title,
      speech: c.lines.map(quote).join(''),
      extra: c.facts?.length ? cells(c.facts) : '',
      choices: c.choices.map((choice) => ({
        label: choice.label,
        detail: choice.detail,
        tone: choice.tone,
        disabled: choice.disabled,
        // Esc hanya boleh memilih yang aman; kasus dengan keputusan berisiko tidak bisa di-Esc.
        escape: choice.escape || (!hasEscape && c.choices.length === 1),
        run: () => {
          const game = getGame();
          const result = applyDcChoice(game, c.key, choice.key);
          if (!result.ok) {
            toast('Pilihan gagal', result.reason, 'bad');
            sfx?.fail?.();
            show(c);
            return;
          }
          if (result.note) toast(c.title, result.note, c.key.startsWith('storm') && choice.key === 'ups' ? 'warn' : 'ok');
          sfx?.click?.();
          onChange();
          follow(choice.go);
        },
      })),
    });
  }

  /** Pemain masuk data center. Kasus unik (kalau ada) tampil sekali, lalu dashboard. */
  function enter({ tab = 'dashboard', story = true } = {}) {
    const game = getGame();
    if (!game || game.status !== 'playing') return;
    if (dashboard.isOpen() || dialog.isOpen()) return;
    const c = story ? pickDcCase(game) : null;
    recordDcVisit(game);
    if (!c) {
      dashboard.open({ tab });
      return;
    }
    markDcSeen(game, c.key);
    show(c);
  }

  return { enter };
}
