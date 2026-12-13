// Rantai ODC: ODC-2 disadap dari tiang ODC-1, lalu data center menampilkan
// tabel kualitas sinyal dan kartu ODC berantai.
export default async function ({ size, shot, open, sleep, BASE }) {
  await size(1280, 800);
  await open(`${BASE}?quality=low&autostart=1&demo=1&chain=1`);
  await sleep(1500);
  await shot('chain-1280-peta');

  await open(`${BASE}?quality=low&autostart=1&demo=1&chain=1&dc=monitoring&story=0`);
  await sleep(1200);
  await shot('chain-1280-monitoring');

  await size(390, 844, true);
  await open(`${BASE}?quality=low&autostart=1&demo=1&chain=1`);
  await sleep(1500);
  await shot('chain-390-peta');
}
