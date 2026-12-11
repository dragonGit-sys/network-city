// Isi dialog warga dan rangkaiannya. State diubah lewat src/state/citizens.js;
// modul ini hanya menyusun kata-kata, angka survei/tagihan, dan pilihan.
import {
  contactFor,
  citizenFor,
  stageOf,
  surveyArea,
  startSurvey,
  confirmSurvey,
  persuadeHouse,
  wishOf,
  wishSummary,
  PERSUADE_COST,
  PERSUADE_CHANCE,
  scheduleOptions,
  scheduleInstall,
  PLANS,
  PLAN_ORDER,
  ARREARS,
  resolveArrears,
  hashString,
} from '../state/citizens.js';
import { rupiah, countdown } from '../util/format.js';
import { clockAt } from './citizen.js';

const STAGE_LABELS = ['Permintaan', 'Survei', 'Daftar rumah', 'Jadwal', 'Pasang'];
const STAGE_INDEX = { request: 0, survey: 1, schedule: 3, install: 4 };

const pickBy = (key, list) => list[hashString(key) % list.length];

const REASON = {
  ketua: (s) => `Saya mewakili warga. Sudah <b>${s.total} rumah</b> yang daftar: anak-anak sekolah daring, ibu-ibu jualan online, bapak-bapak nonton bola.`,
  ibu: () => 'Anak saya sekolah daring, saya juga jualan kue lewat WA. Kuota HP habis terus.',
  warung: () => 'Warung saya mau terima QRIS dan pesanan online, tapi sinyal HP di sini putus-putus.',
  guru: () => 'Saya harus unggah nilai dan materi tiap malam. Tetangga juga banyak yang butuh.',
  ojol: () => 'Aplikasi saya sering hilang sinyal pas nunggu orderan di rumah. Rugi, Kak.',
  mhs: () => 'Kuliah daring tiap hari. Kuota habis buat rapat video, belum lagi tugas kelompok.',
  pensiun: () => 'Cucu-cucu mau video call tiap minggu, gambarnya patah-patah terus.',
  jahit: () => 'Saya jual baju jahitan lewat marketplace. Unggah foto produk saja lama sekali.',
  kos: () => 'Anak-anak kos minta WiFi kencang. Kalau tidak ada, mereka pindah ke kos sebelah.',
  kantor: () => 'Saya sering kerja dari rumah. Rapat online sering putus di tengah presentasi.',
};

const REFUSAL = [
  'Duh, bulan ini lagi pas-pasan, Kak. Nanti dulu ya.',
  'Tetangga bilang internet di sini sering putus. Saya masih ragu.',
  'Saya sudah pakai kuota HP, rasanya cukup. Belum perlu.',
  'Masih saya bicarakan dulu sama keluarga, Kak.',
];

/** "2 Hemat · 1 Keluarga" untuk rumah yang mau, atau tanda strip bila tidak ada. */
function planMix(byPlan) {
  const parts = PLAN_ORDER.filter((k) => byPlan[k]).map((k) => `${byPlan[k]} ${PLANS[k].label.split(' ')[0]}`);
  return parts.length ? parts.join(' · ') : '—';
}

const EXCUSE = [
  'gaji bulan ini telat turun',
  'warung lagi sepi minggu ini',
  'baru bayar uang sekolah anak',
  'uang kos anak-anak belum masuk',
  'ada keluarga yang sakit',
  'orderan lagi sepi',
];

function greeting(game) {
  const h = game.clock / 60;
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18.5) return 'Selamat sore';
  return 'Selamat malam';
}

const quote = (html) => `<p>“${html}”</p>`;

function stagesFor(ticket) {
  const stage = stageOf(ticket);
  const current = STAGE_INDEX[stage];
  return { labels: STAGE_LABELS, current: stage === 'install' && ticket.payload.installed >= ticket.payload.need ? 5 : current };
}

function cells(list) {
  // Item ke-4 `true` = sel lebar (satu baris penuh di layar sempit).
  return `<dl class="cz-facts">${list
    .map(([k, v, tone, wide]) => `<div${tone ? ` data-tone="${tone}"` : ''}${wide ? ' data-wide' : ''}><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('')}</dl>`;
}

/**
 * @param {{dialog: ReturnType<import('./citizen.js').createCitizenDialog>, getGame: () => any,
 *   onChange: () => void, toast: (title:string, body?:string, tone?:string) => void, sfx?: any}} deps
 */
export function createCitizenFlow({ dialog, getGame, onChange, toast, sfx }) {
  const live = (ticket) => {
    const game = getGame();
    return game?.tickets.find((t) => t.id === ticket.id && t.state === 'open') ?? null;
  };
  const later = (label = 'Nanti saya kabari', detail = 'Dialog bisa dibuka lagi dari panel tiket') => ({
    label,
    detail,
    escape: true,
  });

  /** Buka dialog sesuai tahap tiket pasang sekarang. */
  function openForTicket(ticket) {
    const t = live(ticket);
    if (!t || t.type !== 'rtnet') return;
    const stage = stageOf(t);
    if (stage === 'request') request(t);
    else if (stage === 'survey') survey(t);
    else if (stage === 'schedule') schedule(t);
    else status(t);
  }

  function request(ticket) {
    const game = getGame();
    const person = contactFor(ticket);
    const s = surveyArea(game, ticket);
    const reason = (REASON[person.roleKey] ?? REASON.ibu)(s);
    dialog.open({
      person,
      mood: 'happy',
      kicker: `Permintaan pasang · ${ticket.id}`,
      title: pickBy(`${ticket.id}:t`, ['Gang kami mau internet', 'Warga minta dipasangi fiber', 'Sinyal di sini parah, Kak']),
      stages: stagesFor(ticket),
      speech:
        quote(
          `${greeting(game)}, Kak. Saya ${person.name}, ${
            person.roleKey === 'ketua' ? person.role : `${person.role.split(' · ')[0].toLowerCase()} di sini`
          }.`,
        ) +
        quote(reason) +
        quote(
          person.roleKey === 'ketua'
            ? `Minimal <b>${s.need} rumah</b> mau langsung pasang. Kapan bisa disurvei?`
            : `Ada <b>${s.total} rumah</b> di area ini, minimal <b>${s.need}</b> mau langsung pasang. Kapan bisa disurvei?`,
        ),
      extra: cells([
        ['Rumah peminta', `${s.total}`],
        ['Harus tersambung', `${s.need} rumah`],
        ['Tenggat tiket', countdown(ticket.deadline - game.elapsed)],
      ]),
      choices: [
        {
          label: 'Siap, kami survei sekarang',
          detail: 'Tim mengecek tiang, jarak drop, dan paket yang diminati warga',
          run: () => {
            startSurvey(game, ticket.id);
            sfx?.click?.();
            onChange();
            survey(ticket);
          },
        },
        later(),
      ],
    });
  }

  function survey(ticket) {
    const game = getGame();
    const person = contactFor(ticket);
    const s = surveyArea(game, ticket);
    let note;
    if (!s.nearestOdc) note = 'Belum ada ODC aktif. Bangun ODC dan tarik feeder dulu.';
    else if (s.covered === 0) note = `Belum ada tiang ODP yang menjangkau. Pasang tiang ODP (alat 3) di tengah area; ODC terdekat ${s.nearestOdc.id}.`;
    else if (s.ready < s.need) note = `${s.covered} rumah sudah dalam jangkauan tiang, ${s.ready} siap ditarik drop. Sambungkan distribusi dari ${s.nearestOdc.id}.`;
    else note = `${s.ready} rumah siap ditarik drop sekarang.`;
    dialog.open({
      person,
      mood: 'neutral',
      kicker: `Survei lokasi · ${ticket.id}`,
      title: 'Hasil survei di lapangan',
      stages: { labels: STAGE_LABELS, current: 2 },
      speech:
        quote(
          `Dari ${s.wishes.total} rumah, <b>${s.wishes.wanting}</b> sudah mau pasang (${planMix(s.wishes.byPlan)}). ${
            s.wishes.declined.length ? `${s.wishes.declined.length} rumah masih ragu.` : 'Semuanya mau.'
          }`,
        ) +
        quote(
          s.wishes.declined.length
            ? 'Rumah yang ragu bisa dibujuk dengan promo pasang gratis. Klik rumah bertanda abu-abu.'
            : 'Tinggal atur jadwal pemasangannya, Kak.',
        ),
      extra:
        cells([
          ['Mau pasang', `${s.wishes.wanting}/${s.wishes.total}`, s.wishes.wanting >= s.need ? 'ok' : 'warn'],
          ['Paket diminta', planMix(s.wishes.byPlan), '', true],
          ['Terjangkau ODP', `${s.covered}/${s.total}`, s.covered >= s.need ? 'ok' : 'warn'],
          ['Siap disambung', `${s.ready}`, s.ready >= s.need ? 'ok' : ''],
          ['ODC aktif terdekat', s.nearestOdc ? `${s.nearestOdc.id} · ${s.nearestOdc.meters} m` : 'belum ada', s.nearestOdc ? '' : 'bad'],
          ['Rata-rata drop', s.avgDrop != null ? `${s.avgDrop} m` : '—'],
        ]) + `<p class="cz-note"><b>Catatan teknisi:</b> ${note}</p>`,
      choices: [
        {
          label: 'Setuju, atur jadwal pemasangan',
          detail: 'Tiap rumah dipasang sesuai paket yang dia minta dan ditagih per paket',
          run: () => {
            confirmSurvey(game, ticket.id);
            sfx?.click?.();
            onChange();
            schedule(ticket);
          },
        },
        later('Tunda dulu', 'Hasil survei tersimpan, jadwal bisa diatur nanti'),
      ],
    });
  }

  /** Bujuk satu rumah yang menolak dengan promo pasang gratis (sekali per rumah). */
  function persuade(ticket, houseId) {
    const game = getGame();
    const t = live(ticket);
    if (!t) return;
    const house = game.housesById.get(houseId);
    const person = citizenFor(houseId);
    const wish = wishOf(t, houseId);
    if (wish.wants) return;
    const chance = Math.round(PERSUADE_CHANCE * 100);
    dialog.open({
      person,
      mood: wish.tried ? 'annoyed' : 'worried',
      kicker: `Bujuk warga · ${house?.id ?? houseId}`,
      title: wish.tried ? 'Warga tetap menolak' : 'Warga masih ragu',
      speech: quote(pickBy(`${t.id}:${houseId}:alasan`, REFUSAL)) + (wish.tried ? quote('Sudah ya, Kak. Jangan dibujuk terus.') : ''),
      extra: cells([
        ['Paket yang dia incar', (PLANS[wish.plan] ?? PLANS.keluarga).label, '', true],
        ['Promo pasang gratis', rupiah(PERSUADE_COST)],
        ['Peluang berhasil', wish.tried ? '—' : `±${chance}%`],
        ['Kas', rupiah(game.money)],
      ]),
      choices: [
        ...(wish.tried
          ? []
          : [
              {
                label: 'Tawarkan promo pasang gratis',
                detail: `${rupiah(PERSUADE_COST)} dari kas, sekali saja. Bisa berhasil, bisa tidak`,
                disabled: game.money < PERSUADE_COST,
                run: () => {
                  const result = persuadeHouse(game, t.id, houseId);
                  if (!result.ok) {
                    toast('Gagal membujuk', result.reason, 'bad');
                    return;
                  }
                  if (result.success) {
                    sfx?.success?.();
                    toast(`${person.display} setuju`, '“Yaudah deh, boleh dipasang.” Rumahnya jadi bisa dipasang.', 'ok');
                  } else {
                    sfx?.fail?.();
                    toast(`${person.display} tetap menolak`, `Promo ${rupiah(result.cost)} terbuang. Cari rumah lain.`, 'bad');
                  }
                  onChange();
                },
              },
            ]),
        { label: 'Biarkan saja', detail: 'Pilih rumah lain yang sudah mau', escape: true },
      ],
    });
  }

  function schedule(ticket) {
    const game = getGame();
    const person = contactFor(ticket);
    const mix = planMix(wishSummary(ticket).byPlan);
    const options = scheduleOptions(game, ticket);
    const nudge = person.roleKey === 'kos' ? 'Anak-anak kos nanya terus.' : person.roleKey === 'warung' ? 'Biar saya pasang pengumuman di warung.' : 'Biar saya kabari tetangga.';
    const detail = {
      kilat: (o) => `Hadiah tiket +${Math.round(o.bonus * 100)}%, reputasi +${o.rep} · meleset: reputasi ${o.miss}`,
      hariini: (o) => `Hadiah tiket +${Math.round(o.bonus * 100)}%, reputasi +${o.rep} · meleset: reputasi ${o.miss}`,
      antre: () => 'Tanpa bonus, tanpa risiko janji. Tetap harus selesai sebelum tenggat',
    };
    dialog.open({
      person,
      mood: 'happy',
      kicker: `Jadwal pasang · ${ticket.id}`,
      title: 'Kapan teknisi datang?',
      stages: { labels: STAGE_LABELS, current: 3 },
      speech: quote(`Yang daftar: <b>${mix}</b>. Kira-kira kapan bisa dipasang, Kak? ${nudge}`),
      extra: cells([
        ['Jam sekarang', clockAt(game, game.elapsed)],
        ['Tenggat tiket', `${clockAt(game, ticket.deadline)} · ${countdown(ticket.deadline - game.elapsed)}`],
      ]),
      choices: [
        ...options.map((o) => ({
          label:
            o.key === 'antre'
              ? 'Ikut antrean'
              : `${o.label} · janji sebelum ${clockAt(game, o.at)}`,
          detail: o.available ? detail[o.key](o) : 'Sudah tidak sempat sebelum tenggat tiket',
          disabled: !o.available,
          tone: o.key === 'kilat' ? 'warn' : '',
          run: () => {
            const result = scheduleInstall(game, ticket.id, o.key);
            if (!result.ok) {
              toast('Jadwal gagal', result.reason, 'bad');
              return;
            }
            sfx?.click?.();
            toast(
              'Jadwal tercatat',
              o.key === 'antre'
                ? `${person.display} menunggu giliran sebelum tenggat.`
                : `${person.display} menunggu teknisi sebelum ${clockAt(game, o.at)}.`,
              o.key === 'antre' ? '' : 'warn',
            );
            onChange();
          },
        })),
        later('Tunda dulu', 'Paket sudah dipilih, jadwal bisa diatur nanti'),
      ],
    });
  }

  function status(ticket) {
    const game = getGame();
    const person = contactFor(ticket);
    const { installed, need, promise } = ticket.payload;
    const left = promise ? promise.at - game.elapsed : null;
    const mood = promise && left < 0 ? 'annoyed' : promise && left < 25 ? 'worried' : 'neutral';
    let line;
    if (promise && left < 0) line = 'Katanya tadi mau datang jam segitu, Kak. Warga sudah nanya-nanya terus ke saya.';
    else if (promise && left < 25) line = `Sebentar lagi jam ${clockAt(game, promise.at)} ya, Kak. Jadi kan?`;
    else if (installed > 0) line = `Yang sudah nyambung senang sekali. Tinggal <b>${need - installed} rumah</b> lagi, Kak.`;
    else line = 'Warga sudah siap di rumah masing-masing. Ditunggu, Kak.';
    dialog.open({
      person,
      mood,
      kicker: `Progres pasang · ${ticket.id}`,
      title: installed ? `${installed}/${need} rumah tersambung` : 'Warga menunggu teknisi',
      stages: stagesFor(ticket),
      speech: quote(line),
      extra: cells([
        ['Paket diminta', planMix(wishSummary(ticket).byPlan), '', true],
        ['Janji jadwal', promise ? `${clockAt(game, promise.at)} · ${left > 0 ? `sisa ${countdown(left)}` : 'lewat'}` : 'ikut antrean', promise && left < 0 ? 'bad' : promise && left < 25 ? 'warn' : ''],
        ['Tenggat tiket', countdown(ticket.deadline - game.elapsed)],
      ]),
      choices: [{ label: 'Lanjut kerja', detail: 'Pasang tiang ODP, tarik distribusi, lalu drop ke rumah bertanda teal', escape: true }],
    });
  }

  /** Tutup buku dengan tunggakan: satu pelanggan mewakili semua yang telat. */
  function openArrears(bill) {
    const game = getGame();
    const pending = game?.billing?.pending;
    if (!pending) return;
    const person = citizenFor(pending.contactId);
    const others = pending.houseIds.length - 1;
    const remind = Math.round(pending.amount * ARREARS.ingatkan.collect);
    const plans = PLAN_ORDER.filter((k) => bill.byPlan[k]).map((k) => `${bill.byPlan[k]} ${PLANS[k].label.split(' ')[0]}`).join(' · ');
    const react = {
      ingatkan: ['Iya, Kak. Sebagian saya transfer sekarang, sisanya menyusul.', 'ok'],
      keringanan: ['Alhamdulillah, makasih banyak, Kak! Nanti saya cerita ke tetangga.', 'ok'],
      isolir: ['Yah… ya sudah, saya bayar sekarang. Tapi jangan diputus lagi ya.', 'warn'],
    };
    dialog.open({
      person,
      mood: 'worried',
      tone: 'warn',
      kicker: `Tagihan · tutup buku hari ${pending.day}`,
      title: pending.houseIds.length > 1 ? `${pending.houseIds.length} pelanggan telat bayar` : 'Ada yang telat bayar',
      speech:
        quote(`Maaf, Kak… ${pickBy(`${pending.contactId}:${pending.day}`, EXCUSE)}. Boleh minta waktu sedikit?`) +
        (others > 0 ? `<p class="cz-aside">${others} pelanggan lain juga belum bayar dengan alasan serupa.</p>` : ''),
      extra: cells([
        ['Pelanggan ditagih', plans || '—', '', true],
        ['Total tagihan', rupiah(bill.total)],
        ['Sudah dibayar', rupiah(bill.paid + bill.carried), 'ok'],
        ['Tunggakan', `${rupiah(pending.amount)} · ${pending.houseIds.length} rumah`, 'warn', true],
      ]),
      choices: Object.values(ARREARS).map((option) => ({
        label: option.label,
        detail:
          option.key === 'ingatkan'
            ? `Masuk ±${rupiah(remind)} sekarang · reputasi tetap`
            : option.key === 'keringanan'
              ? 'Tidak ada yang masuk kas · reputasi +2'
              : `Masuk ${rupiah(pending.amount)} · reputasi −4, warga kesal`,
        tone: option.key === 'isolir' ? 'bad' : '',
        escape: option.key === 'ingatkan',
        run: () => {
          const result = resolveArrears(game, option.key);
          if (!result.ok) return;
          const [line, tone] = react[option.key];
          toast(`${person.display}: “${line}”`, result.amount ? `+${rupiah(result.amount)} masuk kas` : 'Tunggakan diputihkan', tone);
          onChange();
        },
      })),
    });
  }

  /** Kalimat warga saat tiket pasang selesai (untuk toast). */
  function thanks(ticket) {
    const person = contactFor(ticket);
    const met = ticket.payload.promise?.met;
    const line =
      met === false
        ? 'Akhirnya nyambung juga, walau telat dari janji.'
        : met === true
          ? 'Tepat waktu! Warga puas, nanti saya rekomendasikan ke RT sebelah.'
          : pickBy(ticket.id, ['Makasih, Kak! Anak-anak langsung bisa belajar.', 'Wah, kencang! Makasih banyak, Kak.', 'Alhamdulillah, sudah nyambung semua.']);
    return { title: `${person.display}: “${line}”`, body: `${ticket.payload.installed} rumah aktif · ${planMix(wishSummary(ticket).byPlan)} diminta` };
  }

  return { openForTicket, persuade, openArrears, thanks, isOpen: dialog.isOpen };
}
