/**
 * Isi tutorial: teks kartu langkah, modal penjelasan + gambar, sorotan, dan
 * penanda peta. Dipisah dari mesin langkah (state/tutorial.js) supaya teks bisa
 * disunting tanpa menyentuh logika, dan dipakai ulang oleh "Materi tutorial".
 */
import { rupiah } from '../util/format.js';
import { ODP_RADIUS } from '../state/topology.js';
import { NODE_COST, BUILD_SECONDS } from '../state/build.js';
import { buildProgress, workFor, workProgress, SOC_PLAYBOOK } from '../state/game.js';
import { coveringOdp, TUTORIAL_BONUS } from '../state/tutorial.js';
import {
  INSTALL_FEE,
  POLE_SPACING,
  POLE_COST,
  CABLE_COST,
  ODC_SPLIT,
  ODP_SPLIT,
  ONT_MIN,
  installCost,
} from '../state/network.js';
import { PASSIVE_PER_SUB } from '../state/game.js';

const img = (name) => `img/tutorial/${name}.svg`;
const jt = (n) => `Rp ${(n / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;

/** Modal penjelasan. `body` HTML statis (tanpa input pemain). */
export const MODALS = {
  intro: {
    kicker: 'Tutorial · awal shift',
    title: 'Bangun jaringan pertamamu',
    img: img('ftth-rantai'),
    alt: 'Rantai FTTH: data center (OLT) ke ODC, ke tiang ODP, lalu drop ke rumah',
    body: `
      <p>Semua yang kamu bangun di tutorial <b>tetap dipakai</b> saat shift berjalan, dan biayanya dipotong dari kas seperti biasa. Selesaikan sampai akhir untuk bonus <b>${jt(TUTORIAL_BONUS)}</b>.</p>
      <ul>
        <li><b>Jam berhenti</b> selama tutorial: tidak ada tiket acak, pergantian hari, atau kalah.</li>
        <li>Tiket latihan tidak memotong kas atau SLA. Kalau salah, kamu melihat angka yang <i>seharusnya</i> hilang, lalu boleh coba lagi.</li>
        <li>Kamera: drag kiri geser, drag kanan putar, scroll zoom. WASD dan Q/E juga bisa.</li>
      </ul>`,
  },
  odc: {
    kicker: 'Langkah ODC',
    title: 'ODC: kabinet pembagi di dekat data center',
    img: img('odc-feeder'),
    alt: 'ODC ditaruh di tepi jalan sekitar 150 sampai 200 meter dari data center, menghadap kawasan rumah',
    body: `
      <p>ODC menampung splitter <b>1:${ODC_SPLIT}</b>. Satu port PON di OLT &times; 1:${ODC_SPLIT} di ODC &times; 1:${ODP_SPLIT} di ODP = <b>32 rumah</b>.</p>
      <ul>
        <li>Taruh ODC <b>±150–200 m</b> dari data center di tepi jalan: feeder pendek dan murah, tapi ODC sudah masuk ke kawasan rumah.</li>
        <li>ODC terlalu jauh membuat feeder mahal; terlalu dekat membuat semua kabel distribusi panjang.</li>
        <li>Biaya ${rupiah(NODE_COST.odc)}, dibangun kru ${BUILD_SECONDS.odc} detik.</li>
      </ul>`,
  },
  feeder: {
    kicker: 'Langkah feeder',
    title: 'Kabel udara atau galian?',
    img: img('udara-vs-galian'),
    alt: 'Perbandingan kabel udara dengan tiang tiap 40 meter dan kabel galian di bawah tanah',
    body: `
      <p>Feeder 96 core menyambung data center ke ODC dan menempel bahu jalan.</p>
      <ul>
        <li><b>Udara</b>: ${rupiah(CABLE_COST.feeder.udara)}/m, cepat, butuh tiang penyangga tiap <b>±${POLE_SPACING} m</b> (${rupiah(POLE_COST)} per tiang baru, tiang lama dipakai ulang).</li>
        <li><b>Galian</b>: ${rupiah(CABLE_COST.feeder.galian)}/m, lebih lambat, tanpa tiang, rapi di bawah tanah.</li>
        <li>Untuk latihan, kabel udara paling hemat. Tekan <kbd>G</kbd> untuk ganti mode saat drag.</li>
        <li>Feeder juga bisa <b>disadap</b> di tiang: ODC kedua menyambung di tengah kabel induk tanpa menarik kabel baru dari data center — murah, tapi ikut padam bila feeder induk putus.</li>
      </ul>`,
  },
  ticket: {
    kicker: 'Tiket pertama',
    title: 'Warga minta dipasang internet',
    img: img('tiket-efek'),
    alt: 'Tiket selesai menambah kas, SLA dan reputasi; tiket lewat tenggat memotong ketiganya',
    body: `
      <p>Setelah ODC aktif, warga di sekitarnya mulai minta pasang. Setiap tiket punya <b>tenggat</b>.</p>
      <ul>
        <li>Selesai tepat waktu: upah tiket, pelanggan baru, SLA +2%, reputasi +5.</li>
        <li>Lewat tenggat: SLA &minus;7%, reputasi &minus;5, denda ${rupiah(150_000)}. SLA di bawah 55% = kontrak diputus.</li>
        <li>Buka tiket dari tombol <b>Tiket</b> di kanan atas.</li>
      </ul>`,
  },
  odpDistance: {
    kicker: 'Jarak tiang ODP',
    title: 'Berapa jarak ODP yang baik?',
    img: img('odp-jarak'),
    alt: `Tiang ODP menjangkau rumah dalam radius ${ODP_RADIUS} meter; jarak antar ODP 120 sampai 150 meter`,
    body: `
      <ul>
        <li>Di game ini satu tiang ODP menjangkau rumah dalam <b>${ODP_RADIUS} m</b>. Rumah di luar lingkar tidak bisa ditarik drop.</li>
        <li>Taruh ODP di <b>tengah kelompok rumah</b>, bukan di ujung gang: drop lebih pendek, lebih murah, sinyal lebih kuat.</li>
        <li>Jarak antar ODP <b>±120–150 m</b>: lingkar jangkauan sedikit bertumpuk sehingga tidak ada celah. Lebih rapat dari 100 m boros tiang dan port; lebih jauh dari 180 m meninggalkan rumah tak terjangkau.</li>
        <li>Satu ODP hanya punya <b>${ODP_SPLIT} port</b>. Gang padat butuh ODP lebih rapat.</li>
      </ul>
      <p class="tut-note">Di lapangan, drop biasanya dibatasi ±150–250 m tergantung standar operator. Game memakai ${ODP_RADIUS} m supaya peta tetap padat.</p>`,
  },
  dist: {
    kicker: 'Distribusi',
    title: 'Kabel distribusi dari ODC ke tiang',
    img: img('splitter'),
    alt: 'Splitter 1:4 di ODC membagi ke empat tiang ODP, masing-masing splitter 1:8',
    body: `
      <p>Distribusi 12 core memakai <b>satu output splitter 1:${ODC_SPLIT}</b> di ODC untuk satu tiang ODP.</p>
      <ul>
        <li>Satu modul 1:${ODC_SPLIT} = ${ODC_SPLIT} tiang ODP. Tiang kelima otomatis menambah modul (Rp 450.000) dan memakai port PON baru.</li>
        <li>Distribusi udara ${rupiah(CABLE_COST.distribusi.udara)}/m, galian ${rupiah(CABLE_COST.distribusi.galian)}/m.</li>
        <li>Selama kru bekerja, tenggat tiket di area ini ikut diperpanjang.</li>
      </ul>`,
  },
  drop: {
    kicker: 'Drop ke rumah',
    title: 'Drop pendek = untung, drop panjang = rugi',
    img: img('drop-redaman'),
    alt: 'Biaya dan redaman drop naik sesuai panjang kabel dari ODP ke rumah',
    body: `
      <ul>
        <li>Material drop ${rupiah(2500)}/m + aktivasi ${rupiah(90_000)}. Warga membayar biaya pasang ${rupiah(INSTALL_FEE)}.</li>
        <li>Drop 30 m = ${rupiah(installCost(30))} (untung). Drop ${ODP_RADIUS} m = ${rupiah(installCost(ODP_RADIUS))} (rugi tipis). Inilah alasan ODP harus di tengah rumah.</li>
        <li>Sinyal di ONT rumah harus di atas <b>${ONT_MIN} dBm</b>. Splitter dan konektor menelan ±20 dB, sisanya dimakan panjang kabel.</li>
        <li>Pilih <b>Kabel drop</b> di Shop, lalu klik rumah bertanda <b>teal</b>.</li>
      </ul>`,
  },
  client: {
    kicker: 'Efek ke pelanggan',
    title: 'Pelanggan pertama tersambung',
    img: img('tiket-efek'),
    alt: 'Pelanggan tersambung menambah pendapatan harian',
    body: `
      <ul>
        <li>Setiap pelanggan membayar tagihan sesuai paketnya saat tutup buku (paket Keluarga <b>${rupiah(PASSIVE_PER_SUB)} per hari</b>). Tiap rumah memilih paketnya sendiri (Hemat, Keluarga, atau Ngebut), jadi tagihan berbeda per rumah. Opex harian Rp 1.000.000, jadi kamu butuh ±23 pelanggan untuk impas.</li>
        <li>Pelanggan yang <b>offline</b> karena gangguan membuat SLA dan reputasi turun bila tidak cepat ditangani.</li>
        <li>Berikutnya: latihan menangani gangguan di jaringan yang baru kamu bangun.</li>
      </ul>`,
  },
  noc: {
    kicker: 'Latihan NOC',
    title: 'Alarm: ODP putus, rumah pelanggan offline',
    img: img('noc-alur'),
    alt: 'Alur NOC: alarms, ping, dispatch, lalu van teknisi memperbaiki',
    body: `
      <p>Rumah bertanda <b>merah</b> kehilangan internet. Pelanggan menunggu, tenggat berjalan.</p>
      <ol>
        <li>Buka Terminal (<kbd>3</kbd>) dan ketik <code>alarms</code> untuk melihat alarm aktif.</li>
        <li><code>ping ODP-xx</code> memastikan gejalanya: LOS berarti kabel putus.</li>
        <li><code>dispatch ODP-xx</code> mengirim van teknisi menyusuri jalan. Sampai = pulih.</li>
      </ol>
      <p class="tut-note">Terlambat di shift sungguhan: SLA &minus;9%, reputasi &minus;5, denda ${rupiah(150_000)}.</p>`,
  },
  soc: {
    kicker: 'Latihan SOC',
    title: 'Serangan ke router data center',
    img: img('soc-mitigasi'),
    alt: 'Empat jenis serangan dan mitigasi yang tepat untuk masing-masing',
    body: `
      <p>Baca intel di tiket, lalu pilih <b>satu</b> mitigasi (klik atau tombol <kbd>1</kbd>–<kbd>4</kbd>).</p>
      <ul>
        <li>Port scan &rarr; blokir IP sumber.</li>
        <li>Brute force login &rarr; reset kredensial &amp; MFA.</li>
        <li>DDoS &rarr; rate-limit &amp; scrubbing.</li>
        <li>Ransomware &rarr; isolasi server &amp; restore backup.</li>
      </ul>
      <p class="tut-note">Pilihan salah di shift sungguhan: kas &minus;${rupiah(250_000)}, SLA &minus;6%, dan serangan terus berjalan.</p>`,
  },
};

/** Modal akibat dari kesalahan di tiket latihan. */
export function consequenceModal(event) {
  const loss = (e) =>
    [
      e.sla ? `SLA &minus;${e.sla}%` : null,
      e.reputation ? `reputasi &minus;${e.reputation}` : null,
      e.money ? `kas &minus;${rupiah(e.money)}` : null,
    ]
      .filter(Boolean)
      .join(', ');
  const tail = `<p class="tut-loss"><span>Di shift sungguhan</span><b>${loss(event)}</b></p><p class="tut-note">Ini latihan: tidak ada yang dipotong. Coba lagi.</p>`;
  if (event.kind === 'far') {
    return {
      kicker: 'Akibat · drop ditolak',
      title: 'Rumah ini belum terjangkau tiang ODP',
      img: MODALS.odpDistance.img,
      alt: MODALS.odpDistance.alt,
      tone: 'bad',
      body: `
        <p class="tut-quote">${escapeHtml(event.reason ?? '')}</p>
        <p>Warga tidak bisa dipasang. Ia menunggu, dan bila tenggat tiket habis kamu kena denda. Butuh tiang ODP dalam <b>${ODP_RADIUS} m</b>.</p>
        ${MODALS.odpDistance.body}`,
    };
  }
  if (event.kind === 'noc-late') {
    return {
      kicker: 'Akibat · NOC terlambat',
      title: 'Pelanggan offline terlalu lama',
      img: MODALS.noc.img,
      alt: MODALS.noc.alt,
      tone: 'bad',
      body: `<p>Tenggat gangguan habis sebelum teknisi tiba. Rumah di ODP itu tetap offline dan warga mengeluh.</p>${tail}<p>Alarm dibuka lagi. Jalankan <code>alarms</code> &rarr; <code>ping</code> &rarr; <code>dispatch</code> lebih cepat.</p>`,
    };
  }
  if (event.kind === 'soc-wrong') {
    const play = SOC_PLAYBOOK[event.ticket?.payload?.attack];
    return {
      kicker: 'Akibat · mitigasi salah',
      title: 'Serangan masih berjalan',
      img: MODALS.soc.img,
      alt: MODALS.soc.alt,
      tone: 'bad',
      body: `<p>Mitigasi itu tidak menghentikan <b>${escapeHtml(play?.label ?? 'serangan')}</b>. Baca lagi intelnya: apa yang diserang, dan dari mana?</p>${tail}`,
    };
  }
  const title = event.kind === 'soc-late' ? 'Serangan tidak tertangani' : 'Tiket lewat tenggat';
  return {
    kicker: 'Akibat · tenggat habis',
    title,
    img: MODALS.ticket.img,
    alt: MODALS.ticket.alt,
    tone: 'bad',
    body: `<p>Waktu tiket latihan habis. Tenggatnya diulang supaya kamu bisa menyelesaikannya.</p>${tail}`,
  };
}

const press = (key, label) => `<kbd>${key}</kbd> ${label}`;

/**
 * Kartu langkah: judul, instruksi sesuai kondisi saat ini, sorotan, penanda.
 * @param {string} id langkah
 * @param {{game, tool, panelNodeId}} ctx
 */
export function stepGuide(id, ctx) {
  const { game } = ctx;
  const tut = game.tutorial;
  const t = game.topology;
  const odc = t.odcs[0] ?? null;
  const ticketOf = (kind) => game.tickets.find((x) => x.id === tut.tickets[kind]) ?? null;
  // Alat bangun sekarang diambil dari Shop, jadi sorot tombol Bangun lalu kartu barangnya.
  const shopSel = '.tool[data-tool="shop"]';
  const itemSel = (key) => `[data-action="shop:pick:${key}"]`;
  const toolSel = (key) => {
    if (ctx.tool === key) return [];
    return key === 'inspect' || key === 'terminal' ? [`.tool[data-tool="${key}"]`] : [shopSel, itemSel(key)];
  };
  const wait = (node) => `${node.id} dibangun kru · ${Math.ceil(buildProgress(game, node)?.remaining ?? 0)} dtk lagi.`;
  const working = (node) => {
    const w = node ? workProgress(game, workFor(game, node.id)) : null;
    return w ? `Kru menarik kabel ke ${node.id} · ${Math.ceil(w.remaining)} dtk lagi.` : null;
  };

  switch (id) {
    case 'intro':
      return {
        title: 'Selamat datang di shift pertama',
        text: 'Tutorial ini memandumu membangun jaringan dari nol, lalu melatih NOC dan SOC. Jam berhenti sampai tutorial selesai.',
        next: 'Mulai',
        marker: { x: t.pop.x, z: t.pop.z, radius: 16 },
      };
    case 'odc': {
      const spot = tut.spots.odc;
      if (!odc) {
        return {
          title: 'Pasang ODC',
          text: `${press(2, 'Shop')} \u203a ODC, lalu klik di tepi jalan dalam lingkar kuning, ±170 m dari data center.`,
          highlight: toolSel('odc'),
          marker: spot ? { ...spot, radius: 14 } : null,
        };
      }
      if (odc.status === 'plan') {
        return {
          title: 'Kunci posisi ODC',
          text: `Rencana ${odc.id} belum dibayar. Drag untuk menggeser bila perlu, lalu klik <b>Pasang</b> di panel (${rupiah(NODE_COST.odc)}).`,
          highlight: ['[data-action="confirm"]'],
          marker: { x: odc.x, z: odc.z, radius: 10 },
        };
      }
      return { title: 'ODC dibangun', text: wait(odc), marker: { x: odc.x, z: odc.z, radius: 10 } };
    }
    case 'feeder': {
      const busy = working(odc);
      return {
        title: 'Tarik feeder dari data center',
        text:
          busy ??
          `${press(2, 'Shop')} \u203a Kabel feeder, lalu drag dari data center ke ${odc?.id ?? 'ODC'}. Atau klik <b>Kabel udara</b> di panel ${odc?.id ?? 'ODC'}.`,
        highlight: busy ? [] : [...toolSel('feeder'), '[data-action="cable:udara"]'],
        marker: odc ? { x: odc.x, z: odc.z, radius: 10 } : null,
      };
    }
    case 'pemicu': {
      return {
        title: 'Pemicu permintaan wilayah',
        text:
          'Kluster RW dengan ODP sudah tercover. Klik gedung <b>data center</b>, buka tab <b>Pemasaran</b>, lalu jalankan <b>Selebaran</b> di kluster teratas. Humas menggarap promosi selama durasi tertentu, lalu tiket pasang dari warga datang.',
        highlight: ['[data-dc-act^="pemicu:"]'],
        next: 'Lewati pemicu',
      };
    }
    case 'ticket': {
      const ticket = ticketOf('rtnet');
      return {
        title: 'Buka tiket pasang',
        text: 'Warga minta internet. Klik <b>Tiket</b> di kanan atas lalu pilih tiket latihan.',
        highlight: ['#btn-tickets', ticket ? `.ticket[data-id="${ticket.id}"]` : null].filter(Boolean),
        marker: ticket ? { x: ticket.payload.cx, z: ticket.payload.cz, radius: ticket.payload.radius } : null,
      };
    }
    case 'try-far': {
      const ticket = ticketOf('rtnet');
      return {
        title: 'Coba: pasang tanpa tiang ODP',
        text: 'Klik salah satu rumah bertanda <b>amber</b>. Apa yang terjadi kalau belum ada tiang ODP di dekatnya?',
        next: 'Lewati percobaan',
        highlight: toolSel('inspect'),
        marker: ticket ? { x: ticket.payload.cx, z: ticket.payload.cz, radius: ticket.payload.radius } : null,
      };
    }
    case 'odp': {
      const spot = tut.spots.odp;
      const plan = t.odps.find((o) => o.status === 'plan');
      const building = t.odps.find((o) => o.status === 'building');
      if (building) return { title: 'Tiang ODP ditegakkan', text: wait(building), marker: { x: building.x, z: building.z, radius: 10 } };
      if (plan) {
        const covers = coveringOdp(game)?.id === plan.id;
        return {
          title: 'Periksa jangkauan, lalu pasang',
          text: covers
            ? `Lingkar ${ODP_RADIUS} m menutup rumah peminta. Lihat <b>Rumah dalam ${ODP_RADIUS} m</b> di panel, lalu klik <b>Pasang</b> (${rupiah(NODE_COST.odp)}).`
            : `${plan.id} belum menjangkau rumah amber. Drag tiangnya ke lingkar kuning sampai rumah masuk lingkar ${ODP_RADIUS} m.`,
          highlight: covers ? ['[data-action="confirm"]'] : [],
          marker: spot ? { ...spot, radius: 12 } : null,
        };
      }
      return {
        title: 'Pasang tiang ODP',
        text: `${press(2, 'Shop')} \u203a Tiang ODP, lalu klik di lingkar kuning, di tengah rumah amber. Lingkar hijau-kuning = jangkauan ${ODP_RADIUS} m.`,
        highlight: toolSel('odp'),
        marker: spot ? { ...spot, radius: 12 } : null,
      };
    }
    case 'dist': {
      const odp = coveringOdp(game);
      const busy = working(odp);
      return {
        title: 'Sambungkan distribusi',
        text:
          busy ??
          `${press(2, 'Shop')} \u203a Kabel distribusi, lalu drag dari ${odc?.id ?? 'ODC'} ke ${odp?.id ?? 'tiang ODP'}. Atau klik ${odp?.id ?? 'tiang'} lalu pilih kabel di panel.`,
        highlight: busy ? [] : [...toolSel('distribusi'), '[data-action="cable:udara"]', '[data-action="cable:galian"]'],
        marker: odp ? { x: odp.x, z: odp.z, radius: 10 } : null,
      };
    }
    case 'drop': {
      const ticket = ticketOf('rtnet');
      const left = ticket ? ticket.payload.need - ticket.payload.installed : 0;
      return {
        title: 'Tarik drop ke rumah',
        text: `${press(2, 'Shop')} \u203a Kabel drop, lalu klik rumah bertanda <b>teal</b>. Pilih yang paling dekat ke tiang. Butuh ${left} rumah lagi.`,
        highlight: toolSel('drop'),
        marker: null,
      };
    }
    case 'noc': {
      const ticket = ticketOf('noc');
      const odpId = ticket?.payload.odpId ?? 'ODP';
      const node = t.nodes.get(odpId);
      const marker = node ? { x: node.x, z: node.z, radius: 12 } : null;
      if (!ticket) return { title: 'Latihan NOC', text: 'Menunggu alarm…', marker };
      if (ticket.payload.dispatched) {
        return { title: 'Teknisi berangkat', text: `Van menyusuri jalan menuju ${odpId}. Tunggu sampai tiba.`, marker };
      }
      if (!ticket.payload.diagnosed) {
        return {
          title: 'Diagnosa alarm',
          text: `${press(3, 'Terminal')}, ketik <code>alarms</code> lalu <code>ping ${odpId}</code>.`,
          highlight: toolSel('terminal'),
          marker,
        };
      }
      return {
        title: 'Kirim teknisi',
        text: `Gejala LOS: kabel putus. Ketik <code>dispatch ${odpId}</code> atau klik <b>Kirim teknisi</b>.`,
        highlight: ['[data-action="dispatch"]'],
        marker,
      };
    }
    case 'soc': {
      const ticket = ticketOf('soc');
      const open = ctx.panelTicketId === ticket?.id;
      return {
        title: 'Tahan serangan',
        text: open
          ? 'Baca intel, lalu pilih mitigasi yang paling cocok (klik atau 1–4).'
          : 'Buka tiket SOC latihan dari antrean <b>Tiket</b>.',
        highlight: open ? [] : ['#btn-tickets', ticket ? `.ticket[data-id="${ticket.id}"]` : null].filter(Boolean),
        marker: { x: t.pop.x, z: t.pop.z, radius: 16 },
      };
    }
    case 'finish':
      return {
        title: 'Tutorial selesai',
        text: `Jaringanmu siap. Klik <b>Mulai shift</b>: jam berjalan, tiket acak masuk, dan bonus ${jt(TUTORIAL_BONUS)} cair.`,
        next: 'Mulai shift',
        marker: null,
      };
    default:
      return { title: 'Tutorial', text: '' };
  }
}

/** Modal yang dibuka saat langkah dimulai (urut). */
export const STEP_MODALS = {
  intro: ['intro'],
  odc: ['odc'],
  feeder: ['feeder'],
  ticket: ['ticket'],
  dist: ['dist'],
  drop: ['drop'],
  noc: ['client', 'noc'],
  soc: ['soc'],
};

/** Urutan untuk "Materi tutorial" (baca ulang dari tombol ?). */
export const MATERIAL_ORDER = ['intro', 'odc', 'feeder', 'ticket', 'odpDistance', 'dist', 'drop', 'client', 'noc', 'soc'];

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
