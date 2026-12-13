/**
 * Suara dua penasihat. Modul murni (tanpa DOM): memetakan "apa yang sedang
 * dilihat pemain" ke tokoh yang tepat, ekspresi, dan kalimatnya.
 *
 *  - Pak Antok, Kepala Teknis Lapangan: ODC, ODP, tiang, kabel, port, kru, NOC, van.
 *  - Bu Rina, Kepala Manajer: rumah/warga, tiket pasang, kas, SLA, reputasi,
 *    target dan bintang level, SOC.
 */
import { rupiahShort } from '../util/format.js';
import { INSTALL_FEE, OLT_PON_PORTS, SPLITTER_MODULE_COST } from '../state/network.js';
import { ODP_RADIUS } from '../state/topology.js';
import { citizenFor } from '../state/citizens.js';
import { REGIONS } from '../state/regions.js';
import { odcCapacity, ponUsed, dropPreview, ticketForHouse, SOC_PLAYBOOK } from '../state/game.js';
import { TOWER_RADIUS, TOWER_SECONDS, TOWER_SPAN_RADIUS, poweredOdcs, gensetDaily } from '../state/power.js';

export const ADVISORS = {
  antok: { name: 'Pak Antok', role: 'Kepala Teknis Lapangan', moods: ['senang', 'bangga', 'sedih', 'marah'] },
  rina: { name: 'Bu Rina', role: 'Kepala Manajer', moods: ['senang', 'bangga', 'serius', 'khawatir'] },
};

/** Alamat gambar potret; PNG bisa menggantikan SVG dengan mengganti ekstensi di sini. */
export const portraitUrl = (who, mood) => `img/advisor/${who}-${mood}.svg`;

function line(who, mood, text) {
  const a = ADVISORS[who];
  return { who, mood, text, name: a.name, role: a.role, img: portraitUrl(who, mood) };
}

const rp = (n) => rupiahShort(n);

/** Tokoh yang mendampingi tiap langkah tutorial. */
export function advisorFor(stepId) {
  switch (stepId) {
    case 'odc':
    case 'feeder':
    case 'odp':
    case 'dist':
      return { who: 'antok', mood: 'senang' };
    case 'noc':
      return { who: 'antok', mood: 'sedih' };
    case 'try-far':
      return { who: 'rina', mood: 'serius' };
    case 'soc':
      return { who: 'rina', mood: 'khawatir' };
    case 'finish':
      return { who: 'rina', mood: 'bangga' };
    default:
      return { who: 'rina', mood: 'senang' };
  }
}

import { isLive, openFeederCut } from '../state/dependency.js';

const openNoc = (game, odpId) =>
  game.tickets.find((t) => t.state === 'open' && t.type === 'noc' && t.payload.odpId === odpId) ?? null;

const stormy = (game) => game.weather?.kind === 'badai' || game.weather?.kind === 'hujan';

function popLine(game) {
  const t = game.topology;
  const used = ponUsed(game);
  if (!t.odcs.length) {
    return line('antok', 'senang', `Data center aman, Bos. Mulai dari ODC pertama sekitar 150–200 m dari sini, di tepi jalan.`);
  }
  return line('antok', used >= OLT_PON_PORTS ? 'sedih' : 'senang', `Data center jalan normal. Port PON OLT terpakai ${used}/${OLT_PON_PORTS}.`);
}

function odcLine(node, game) {
  if (node.status === 'plan') {
    return line('antok', 'senang', `Rencana ${node.id} belum dibayar. Geser ke tepi jalan yang lega, lalu pasang.`);
  }
  if (node.status === 'building') {
    return line('antok', 'senang', `Kru lagi memasang ${node.id}. Tunggu kabinetnya berdiri dulu, Bos.`);
  }
  if (!node.fed) {
    return line('antok', 'sedih', `${node.id} sudah berdiri tapi belum dapat feeder. Tarik kabel dari data center, Bos.`);
  }
  const cut = openFeederCut(game, node.id);
  if (cut) {
    const odps = cut.payload.odpIds?.length ?? 0;
    return line(
      'antok',
      'marah',
      `Feeder ${node.id} putus! ${odps} ODP dan ${cut.payload.houseCount} pelanggan padam. Dispatch ${node.id}, bukan tiap ODP — satu perbaikan cukup.`,
    );
  }
  const cap = odcCapacity(node);
  if (cap.outputsUsed >= cap.outputs) {
    return line(
      'antok',
      'sedih',
      `Output splitter ${node.id} habis (${cap.outputsUsed}/${cap.outputs}). Tiang ODP berikutnya akan menambah modul ${rp(SPLITTER_MODULE_COST)}.`,
    );
  }
  const mode = node.feeder?.mode === 'galian' ? 'galian' : 'udara';
  return line('antok', 'bangga', `${node.id} sehat. Feeder ${mode} ${node.feeder?.meters ?? 0} m, output terpakai ${cap.outputsUsed}/${cap.outputs}.`);
}

function towerLine(node, game) {
  if (node.status === 'plan') {
    return line('antok', 'senang', `Rencana ${node.id} belum dibayar. Cari bahu jalan yang lega — menara memberi daya ODC dalam ${TOWER_RADIUS} m.`);
  }
  if (node.status === 'building') {
    return line('antok', 'senang', `Kru Lapangan mengecor pondasi ${node.id}, lalu menyambung rangka baja. ${TOWER_SECONDS} detik lagi, Bos.`);
  }
  const fed = poweredOdcs(game).size;
  const genset = gensetDaily(game);
  if (!fed) {
    return line(
      'antok',
      'sedih',
      `${node.id} sudah berdiri tapi belum ada ODC di radius ${TOWER_RADIUS} m. Selama itu ODC menyalakan genset ${rp(genset)}/hari.`,
    );
  }
  const tail = genset > 0 ? ` ODC di luar radius masih genset ${rp(genset)}/hari.` : '';
  return line('antok', 'bangga', `${node.id} menyuplai ${fed} ODC (radius ${TOWER_RADIUS} m), kabel udara ${TOWER_SPAN_RADIUS} m sekitar tak perlu tiang.${tail}`);
}

function odpLine(node, game) {
  if (node.status === 'plan') {
    const reach = node.houses.filter((h) => !h.installed).length;
    return line(
      'antok',
      'senang',
      `Tiang ini menjangkau ${reach} rumah dalam ${ODP_RADIUS} m. Geser ke tengah kelompok rumah supaya drop pendek.`,
    );
  }
  if (node.status === 'building') {
    return line('antok', 'senang', `Kru lagi menegakkan ${node.id}. Sebentar lagi bisa dikabeli.`);
  }
  const alarm = openNoc(game, node.id);
  if (alarm) {
    return line(
      'antok',
      'marah',
      stormy(game) && alarm.payload.symptom === 'los'
        ? `${node.id} putus lagi gara-gara cuaca! Kirim van sekarang, Bos.`
        : `${node.id} bermasalah (${alarm.payload.symptom === 'los' ? 'link putus' : 'latensi tinggi'}). Diagnosa di terminal, lalu kirim van.`,
    );
  }
  if (!isLive(game, node)) {
    const odc = node.odcId;
    return line('antok', 'marah', `${node.id} padam karena feeder ${odc} putus. Perbaiki feedernya dulu; tiket ODP-nya tidak perlu.`);
  }
  if (!node.fed) {
    return line('antok', 'sedih', `${node.id} belum dapat distribusi dari ODC. Tarik kabel dulu, Bos.`);
  }
  const left = node.ports - node.used;
  if (left <= 0) {
    return line('antok', 'marah', `Port ${node.id} sudah habis. Warga baru tidak bisa tersambung sebelum ada tiang ODP baru di dekatnya.`);
  }
  if (left === 1) {
    return line('antok', 'sedih', `${node.id} tinggal satu port, Bos. Pasang tiang baru di dekatnya.`);
  }
  if (node.used === 0) {
    return line('antok', 'senang', `${node.id} siap pakai, belum ada pelanggan. Tarik drop ke rumah yang minta pasang.`);
  }
  return line('antok', node.used >= node.ports - 3 ? 'senang' : 'bangga', `${node.id} melayani ${node.used}/${node.ports} pelanggan. Kerja bagus.`);
}

function poleLine(pole) {
  return line(
    'antok',
    'senang',
    pole.used
      ? `Tiang ${pole.id} menopang kabel udara. Jangan dipindah, Bos.`
      : `Tiang ${pole.id} belum dipakai. Bisa digeser, atau dibongkar dengan tombol Delete (dana kembali sebagian).`,
  );
}

function houseLine(house, game) {
  const person = citizenFor(house.id);
  if (house.installed) {
    if (house.odpId && openNoc(game, house.odpId)) {
      return line('rina', 'khawatir', `${person.display} offline dan mulai mengeluh. Minta Pak Antok kirim teknisi ke ${house.odpId}.`);
    }
    if (house.odpId && !isLive(game, game.topology.nodes.get(house.odpId))) {
      return line('rina', 'khawatir', `${person.display} ikut padam karena feeder ODC putus, bukan masalah di rumahnya. Teknisi cukup ke ODC.`);
    }
    return line('rina', 'bangga', `${person.display} sudah berlangganan lewat ${house.odpId}. Pelanggan puas, SLA aman.`);
  }
  const ticket = ticketForHouse(game, house.id);
  if (!ticket) {
    return line('rina', 'serius', `${house.id} belum minta pasang. Tunggu tiket dari warga dulu.`);
  }
  const odp = house.odpId ? game.topology.nodes.get(house.odpId) : null;
  if (!odp) {
    return line('rina', 'serius', `Warga ${house.id} sudah menunggu, tapi belum ada tiang ODP dalam ${ODP_RADIUS} m. Bicarakan dengan Pak Antok.`);
  }
  if (odp.status !== 'built' || !odp.fed) {
    return line('rina', 'serius', `Warga ${house.id} menunggu ${odp.id} selesai dan tersambung. Kita tunggu tim teknik.`);
  }
  const preview = dropPreview(game, house);
  const profit = INSTALL_FEE - preview.cost;
  const meters = Math.round(preview.meters);
  if (odp.used >= odp.ports) {
    return line('rina', 'khawatir', `Warga ${house.id} sudah menunggu, tapi port ${odp.id} penuh. Perlu tiang ODP baru.`);
  }
  return line(
    'rina',
    profit > 0 ? 'senang' : 'serius',
    profit > 0
      ? `Warga ${house.id} sudah menunggu. Drop ${meters} m, untung ${rp(profit)}.`
      : `Warga ${house.id} sudah menunggu. Drop ${meters} m, margin tipis (${rp(profit)}). Tiang lebih dekat akan lebih hemat.`,
  );
}

function ticketLine(ticket, game) {
  if (ticket.type === 'noc') {
    const los = ticket.payload.symptom === 'los';
    return line(
      'antok',
      los && stormy(game) ? 'marah' : 'sedih',
      `Alarm ${ticket.payload.odpId}: ${los ? 'link putus' : 'latensi tinggi'}. Diagnosa di terminal lalu kirim van, atau serahkan ke kru NOC kalau ada yang bebas. Jangan dibiarkan lama, pelanggan bisa berhenti.`,
    );
  }
  if (ticket.type === 'soc') {
    const play = SOC_PLAYBOOK[ticket.payload.attack];
    return line('rina', 'khawatir', `Serangan ${play?.label ?? 'siber'}! Pilih mitigasi yang tepat sebelum timer habis, atau SLA yang menanggung.`);
  }
  if (ticket.type === 'config') {
    return line('rina', 'serius', `Tiket konfigurasi dari pelanggan bisnis. Kerjakan di lab, lalu kumpulkan hasilnya.`);
  }
  return line('rina', 'senang', `Ada warga minta dipasang, ${ticket.payload.need} rumah. Tutup areanya dengan tiang ODP lalu tarik drop.`);
}

function expiredLine(ticket) {
  if (ticket.type === 'noc') {
    return line('antok', 'marah', `Alarm ${ticket.payload.odpId} lewat tenggat. Warga kehilangan internet terlalu lama, Bos.`);
  }
  if (ticket.type === 'soc') {
    return line('rina', 'khawatir', 'Serangan tidak tertangani dan SLA ikut turun. Kita harus lebih sigap.');
  }
  return line('rina', 'khawatir', 'Tiket lewat tenggat. Warga kecewa dan reputasi kita turun.');
}

function paydayLine(event) {
  return line('rina', 'serius', `Gajian hari ${event.day}: ${rp(event.total)} untuk ${event.lines.length} pegawai. Laporan lengkapnya ada di tab Keuangan, data center.`);
}

function churnLine(event) {
  const n = event.houses.length;
  return line('rina', 'khawatir', `${n} pelanggan berhenti karena ${event.odpId} dibiarkan mati. Keluhan yang diabaikan akhirnya jadi kehilangan, Bos.`);
}

function regionLine(regionId) {
  const region = REGIONS[regionId] ?? REGIONS.pusat;
  return line('antok', 'senang', `Data center berdiri di ${region.name}. ${region.blurb}`);
}

function campaignLine(who, total) {
  if (who === 'antok') {
    return line('antok', 'bangga', 'Jaringan sebesar ini tetap hidup, Bos. Di mode bebas hujan dan badai makin sering tiap dua hari, jadi siapkan tiang cadangan.');
  }
  return total >= 15
    ? line('rina', 'bangga', 'Sempurna: 15 dari 15 bintang! Warga Kebayoran Baru percaya penuh pada jaringan kita.')
    : line('rina', 'senang', `Kampanye tamat dengan ${total} dari 15 bintang. Mau mengejar bintang penuh, atau langsung ke mode bebas?`);
}

function freeEndLine(subject) {
  const { day, broke = [] } = subject;
  return broke.length
    ? line('rina', 'bangga', `Kita tumbang di hari ${day}, tapi itu rekor baru. Coba lagi dan pecahkan lagi.`)
    : line('rina', 'khawatir', `Kita tumbang di hari ${day}. ${subject.reason ?? ''} Jaringannya kembali seperti awal mode bebas kalau kita ulang.`.replace('  ', ' '));
}

/** Pembuka tantangan harian: tokoh yang berwenang atas topiknya membacakan tugasnya. */
function challengeLine(challenge) {
  const who = challenge.who;
  return line(who, who === 'antok' ? 'senang' : 'serius', `Tantangan hari ini: ${challenge.text}`);
}

function challengeResultLine(outcome, who) {
  const text =
    outcome.stars >= 3
      ? 'Bersih tanpa cacat. Tiga bintang!'
      : outcome.stars >= 1
        ? `Berhasil dengan ${outcome.stars} bintang. Coba lagi kalau mau mengejar bintang penuh.`
        : `Belum berhasil. ${outcome.reason ?? ''} Kita bisa coba lagi, jaringan mode bebasmu aman.`.replace('  ', ' ');
  if (who === 'antok') return line('antok', outcome.stars >= 3 ? 'bangga' : outcome.stars >= 1 ? 'senang' : 'sedih', text);
  return line('rina', outcome.stars >= 3 ? 'bangga' : outcome.stars >= 1 ? 'senang' : 'khawatir', text);
}

function levelLine(outcome) {
  if (outcome.status !== 'won') {
    return line('rina', 'khawatir', `Kita belum sampai target. ${outcome.reason ?? ''} Ulangi, jaringannya tetap kita pegang dari awal level.`.replace('  ', ' '));
  }
  if (outcome.stars >= 3) return line('rina', 'bangga', 'Luar biasa. Target, SLA, dan kas semuanya terlampaui. Bintang penuh!');
  if (outcome.stars === 2) return line('rina', 'senang', 'Target dan SLA tercapai. Tambah kas akhir untuk bintang ketiga.');
  return line('rina', 'senang', 'Target tercapai. Jaga SLA di atas 85% untuk bintang kedua.');
}

function dayLine(event, game) {
  const net = event.passive - event.opex;
  if (game.sla < 70) {
    return line('rina', 'khawatir', `Hari ${event.day} tutup buku. SLA tinggal ${Math.round(game.sla)}%, hati-hati dengan gangguan.`);
  }
  if (net < 0) {
    return line('rina', 'serius', `Hari ${event.day} tutup buku: pemasukan ${rp(event.passive)}, biaya ${rp(event.opex)}. Kas turun, kita butuh lebih banyak pelanggan.`);
  }
  return line('rina', 'senang', `Hari ${event.day} tutup buku: pemasukan ${rp(event.passive)}, biaya ${rp(event.opex)}. Kas bertambah.`);
}

/**
 * Kalimat penasihat untuk satu subjek.
 * @param {{kind:'node'|'pole'|'house'|'ticket'|'expired'|'level'|'day', [key:string]:any}} subject
 * @returns {{who:'antok'|'rina', mood:string, text:string, name:string, role:string, img:string}|null}
 */
export function advisorLine(subject, game) {
  switch (subject?.kind) {
    case 'node': {
      const node = subject.node;
      if (node.kind === 'pop') return popLine(game);
      if (node.kind === 'odc') return odcLine(node, game);
      if (node.kind === 'odp') return odpLine(node, game);
      if (node.kind === 'tower') return towerLine(node, game);
      return null;
    }
    case 'pole':
      return poleLine(subject.pole);
    case 'house':
      return houseLine(subject.house, game);
    case 'ticket':
      return ticketLine(subject.ticket, game);
    case 'expired':
      return expiredLine(subject.ticket);
    case 'level':
      return levelLine(subject.outcome);
    case 'challenge':
      return challengeLine(subject.challenge);
    case 'challenge-result':
      return challengeResultLine(subject.outcome, subject.who);
    case 'campaign':
      return campaignLine(subject.who, subject.total ?? 0);
    case 'free-end':
      return freeEndLine(subject);
    case 'day':
      return dayLine(subject.event, game);
    case 'payday':
      return paydayLine(subject.event);
    case 'churn':
      return churnLine(subject.event);
    case 'region':
      return regionLine(subject.id);
    default:
      return null;
  }
}
