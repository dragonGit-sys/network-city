import { resolveInput, labPrompt } from './menu-path.js';

const GAME_PROMPT = 'noc@jw:~$';

const LAB_HELP = [
  { text: 'Mode lab: ketik perintah RouterOS asli (path lengkap atau relatif).', tone: 'dim' },
  { text: '  /ip address       pindah menu · ".." naik satu level · "/" ke root', tone: 'dim' },
  { text: '  print             jalankan perintah di menu aktif', tone: 'dim' },
  { text: '  lab list          daftar skenario · lab start <id> · lab submit · lab hint', tone: 'dim' },
  { text: '  lab status        status koneksi lab', tone: 'dim' },
  { text: '  lab reset         pulihkan lab ke keadaan awal (butuh beberapa detik)', tone: 'dim' },
  { text: '  lab exit          kembali ke terminal NOC', tone: 'dim' },
];

const toLines = (text, tone = '') =>
  String(text ?? '')
    .split('\n')
    .filter((line, i, all) => line.length || i < all.length - 1)
    .map((line) => ({ text: line, tone }));

/**
 * Shell lab: menjembatani terminal game ke backend. Tidak menyentuh DOM,
 * hanya meminta prompt diganti lewat `setPrompt`.
 */
export function createLabShell({ client, setPrompt = () => {} } = {}) {
  const shell = {
    active: false,
    path: [],
    /** Perintah `lab <nama>` tambahan (dipakai skenario). (args) => Promise<lines> */
    commands: new Map(),

    /** Apakah masukan ini ditangani shell lab? */
    wants(raw) {
      const first = String(raw).trim().split(/\s+/)[0]?.toLowerCase();
      if (first === 'clear') return false; // layar dibersihkan oleh terminal game
      return first === 'lab' || shell.active;
    },

    async handle(raw) {
      const text = String(raw).trim();
      const [head, sub = '', ...rest] = text.split(/\s+/);
      if (head.toLowerCase() === 'lab') return shell.labCommand(sub.toLowerCase(), rest);

      if (!shell.active) return [{ text: 'Mode lab belum aktif. Ketik: lab connect', tone: 'warn' }];
      if (text === 'help' || text === '?') return LAB_HELP;

      const resolved = resolveInput(shell.path, text);
      if (resolved.kind === 'empty') return [];
      if (resolved.kind === 'nav') {
        shell.path = resolved.path;
        setPrompt(labPrompt(shell.path));
        return [];
      }
      return shell.exec(resolved.command);
    },

    async exec(command) {
      try {
        const res = await client.request('exec', { command });
        if (!res.ok) return [{ text: res.message ?? 'Perintah gagal.', tone: res.code === 'blocked' ? 'warn' : 'bad' }];
        return [...toLines(res.output), ...toLines(res.error, 'bad')];
      } catch (err) {
        return [{ text: err.message, tone: 'bad' }];
      }
    },

    async labCommand(sub, args) {
      switch (sub) {
        case '':
        case 'help':
          return [
            { text: 'lab connect | status | reset | exit', tone: 'dim' },
            ...(shell.commands.size ? [{ text: `skenario: ${[...shell.commands.keys()].map((k) => `lab ${k}`).join(' | ')}`, tone: 'dim' }] : []),
          ];
        case 'connect': {
          try {
            const res = await client.request('status');
            if (!res.ok) return [{ text: res.message ?? 'Status lab gagal.', tone: 'bad' }];
            shell.active = true;
            shell.path = [];
            setPrompt(labPrompt(shell.path));
            return [
              { text: res.ready ? 'Terhubung ke CHR. Ketik "help" untuk bantuan lab.' : 'Backend aktif, tetapi CHR belum siap. Coba "lab reset".', tone: res.ready ? 'ok' : 'warn' },
            ];
          } catch (err) {
            return [{ text: err.message, tone: 'bad' }];
          }
        }
        case 'status': {
          try {
            const res = await client.request('status');
            const label = !res.ok ? res.message : res.busy ? 'sedang direset' : res.ready ? 'CHR siap' : 'CHR tidak merespons';
            return [{ text: `Lab: ${label}`, tone: res.ok && res.ready ? 'ok' : 'warn' }];
          } catch (err) {
            return [{ text: err.message, tone: 'bad' }];
          }
        }
        case 'reset': {
          try {
            const res = await client.request('reset');
            shell.path = [];
            if (shell.active) setPrompt(labPrompt(shell.path));
            return [{ text: res.ok ? 'Lab dipulihkan ke keadaan awal.' : res.message ?? 'Reset gagal.', tone: res.ok ? 'ok' : 'bad' }];
          } catch (err) {
            return [{ text: err.message, tone: 'bad' }];
          }
        }
        case 'exit':
          shell.active = false;
          shell.path = [];
          setPrompt(GAME_PROMPT);
          return [{ text: 'Kembali ke terminal NOC.', tone: 'dim' }];
        default: {
          const extra = shell.commands.get(sub);
          if (extra) return extra(args, shell);
          return [{ text: `Perintah "lab ${sub}" tidak dikenal. Ketik: lab help`, tone: 'bad' }];
        }
      }
    },
  };
  return shell;
}
