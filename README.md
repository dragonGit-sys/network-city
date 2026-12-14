# network-city — Jaringan Warga

Game simulasi operator jaringan internet kota, dibangun dengan Three.js dan Vite.
Diorama Kebayoran Baru memakai data OpenStreetMap asli (6.463 bangunan, 1.911 ruas
jalan; data © OpenStreetMap contributors, ODbL).

## Kasus

- **RT/RW net** — pilih area terdekat dari data center, tarik backbone (udara atau
  galian) lalu sambungkan rumah warga.
- **NOC** — tangani alarm jaringan; teknisi berangkat lewat jalur jalan asli.
- **SOC** — mitigasi serangan dengan playbook yang tepat.

UI berbahasa Indonesia, perintah terminal dalam bahasa Inggris.

- **Konfigurasi (lab)** — tiket baru mulai hari ke-2: warga minta VLAN, PPPoE + limit
  bandwidth, blokir penyerang di firewall, atau hardening router. Kamu mengetik perintah
  RouterOS asli di terminal game; perintahnya jalan di Mikrotik CHR lokal dan hasilnya
  dinilai. Butuh backend lokal dan CHR, lihat [docs/LAB.md](docs/LAB.md). Tanpa lab, game
  tetap jalan dan tiket konfigurasi tidak muncul.

- **Pembangunan** — ODC (14 detik) dan tiang ODP (9 detik) dibangun kru setelah dibayar:
  badan naik dari tanah dengan perancah, debu dan truk, lalu baru bisa dikabel. Kabel
  feeder/distribusi tumbuh dari sumber dengan truk keranjang (udara, tiang berdiri satu
  per satu) atau ekskavator (galian, parit dibuka lalu ditambal). Drop ke rumah juga
  tumbuh. Semua ikut jeda dan kecepatan 2×/3×. Kualitas Rendah atau
  `prefers-reduced-motion` mematikan debu, kru dan perancah.

- **Shop** — bottom bar tinggal tiga tombol: **Periksa**, **Shop** (tengah), **Terminal**
  (pintasan 1/2/3). Semua alat bangun pindah ke Shop dengan empat tab (Jaringan, Kabel,
  Daya, Hardware & Software), harga ikut konstanta biaya dan modifier wilayah, dan angka
  1–9 memilih barang di tab yang terbuka. Barang terbuka bertahap mengikuti level; menara
  SUTET baru terbuka di Level 3. Katalognya ada di `src/state/shop.js`.
- **Tiga jenis kabel** — feeder 96 core dari data center ke ODC (boleh menyadap dari ODC
  lain), distribusi 12 core dari ODC ke tiang ODP sesuai kapasitas ODC, dan drop 1 core
  dari ODP ke rumah. Salah sambung ditolak dengan pesan yang jelas; **G** tetap mengganti
  udara/galian.
- **Menara SUTET** — Rp 1,8 jt, dibangun kru Lapangan 14 detik, membongkar mengembalikan
  40%. ODC dalam radius 420 m memakai listrik jaringan; di luar radius ODC menyalakan
  genset Rp 350 rb/hari (tampil di panel ODC dan tab Data Center). Kabel udara dalam 120 m
  sekitar menara tidak perlu tiang. Angkanya di `src/state/power.js`.
- **Bongkar** — tiang yang belum menopang kabel udara dibongkar dengan klik tiang lalu
  **Delete** (dana kembali 40%). ODP dan ODC terbangun punya tombol **Bongkar** di panelnya
  (atau **Delete** saat terpilih) dengan kartu konfirmasi. Dana kembali 40% dari biaya
  pasang, kabel tidak dikembalikan. Membongkar ODP memutus pelanggannya (SLA −1,5 dan
  reputasi −2 per pelanggan, SLA maksimal −12), menghapus tiket NOC ODP itu, dan membebaskan
  output ODC. ODC hanya bisa dibongkar bila tidak ada ODP yang tersambung. Tiang kabel udara
  yang tidak terpakai lagi tetap berdiri dan dibongkar sendiri. Dimatikan selama tutorial.
  Aturannya ada di `demolishNode`/`demolishPole` (`src/state/build.js`).
- **Simpan progres** — permainan tersimpan otomatis di `localStorage` (tiap 10 detik,
  setelah kejadian penting, dan saat tab ditutup). Saat dibuka lagi, kartu awal
  menampilkan **Lanjutkan** (dibuka dalam keadaan dijeda) atau **Mulai baru** (dengan
  konfirmasi, menghapus simpanan). Level yang selesai atau gagal tidak bisa dilanjutkan
  dari tengah; kartu hasilnya menawarkan lanjut ke level berikutnya atau ulangi level.
- **Tutorial** — kunjungan pertama memulai shift dengan tutorial 11 langkah: ODC, feeder,
  tiket pasang, percobaan klik rumah tanpa ODP, tiang ODP (jangkauan 90 m, jarak antar
  ODP ±120–150 m), distribusi, drop, latihan NOC, dan latihan SOC. Tiap langkah punya
  kartu arahan, sorotan tombol, penanda di peta, dan modal bergambar
  (`public/img/tutorial/`). Jam, tiket acak, dan kondisi kalah ditahan selama tutorial.
  Tiket latihan tidak memotong kas/SLA; kesalahan menampilkan angka yang seharusnya
  hilang. Yang dibangun tetap dipakai; selesai memberi bonus Rp 2 juta, Lewati tanpa
  bonus. Materi bisa dibaca ulang dari tombol **?** → Materi tutorial.
- **Kampanye 5 level** — Gang Pertama (3 hari, 8 pelanggan), Kebayoran Utara (4 hari, 20),
  Pusat Kota (5 hari, 35, SOC mulai muncul), Musim Hujan (6 hari, 55, cuaca lebih galak),
  Kota Penuh (7 hari, 80). Jaringan, pelanggan, dan kas terbawa ke level berikutnya. Tiap
  level memberi 1–3 bintang: ★ target pelanggan, ★★ plus SLA ≥ 85%, ★★★ plus kas akhir di
  atas target. Bintang yang menyala ditampilkan di bawah meter SLA. Level yang gagal diulang
  dari kondisi awalnya. Angka level ada di `src/state/levels.js`.
- **Pak Antok dan Bu Rina** — dua penasihat yang muncul sebagai dialog saat kamu memeriksa
  sesuatu. Pak Antok (Kepala Teknis Lapangan) membahas ODC, tiang, kabel, port, dan gangguan
  NOC; Bu Rina (Kepala Manajer) membahas warga, tiket, kas, SLA, SOC, dan hasil level. Dialog
  bisa ditutup atau dimatikan (tombol di panel **?**). Potretnya SVG buatan skrip:
  `node scripts/make-advisors.mjs` membuat ulang 8 file di `public/img/advisor/`; file PNG
  bisa menggantikannya dengan mengubah `portraitUrl` di `src/ui/advisor-lines.js`.
- **Balon rumah** — WiFi amber (minta pasang, belum terjangkau ODP), WiFi teal (siap ditarik
  drop), silang merah (pelanggan offline karena NOC), wajah tokoh (tiket penting), dan
  centang hijau kecil (pelanggan, hanya saat kamera dekat). Klik balon sama dengan klik rumah.
- **Blueprint** — kota putih dengan jaringan biru dan node sebagai cakram. Menyala otomatis
  saat alat kabel feeder, distribusi, atau drop dipakai; tombol **B** atau tombol di dock
  mengunci tetap menyala.
- **Mode bebas dan tantangan harian** — setelah level 5: mode bebas di jaringan yang sama,
  tanpa batas hari, kesulitan naik tiap 2 hari, rekor (hari, pelanggan, kas) tersimpan.
  Kalah di mode bebas tidak menghapus kampanye. **Tantangan hari ini** (satu dari 10 templat,
  sama untuk semua pemain pada tanggal yang sama) berjalan satu hari game di salinan
  jaringanmu dan hasilnya dibuang; hanya bintang terbaik per tanggal yang disimpan
  (kalender 7 hari).

- **Lokasi data center** — setelah tutorial (atau dilewati) pilih salah satu dari empat wilayah:
  Pusat Kota (jaringan tutorial dipakai, tanpa bonus), Pinggir Utara, Selatan, atau Barat
  (jaringan tutorial dibongkar, bonus kas Rp 5/6/8 jt). Tiap wilayah punya tantangan sendiri
  (harga kabel dan tiang, frekuensi tiket, cuaca, permintaan paket cepat). Aturannya ada di
  `src/state/regions.js`.
- **Kru dan gaji** — mulai dengan tiga kru dari paket Tim Pembangun, Seimbang, atau Responder
  (sudah termasuk biaya operasional). Rekrut Lapangan, Teknisi NOC, Security, Network Engineer, atau
  Humas di tab **Tim** data center; gaji tampil bulanan, menumpuk harian, dan dibayar penuh tiap
  5 hari game (laporan di tab **Keuangan**). Kru Lapangan mempercepat bangunan dan kabel; tiket NOC,
  SOC, dan konfigurasi punya tombol **Serahkan ke kru**. Tanpa kru berskill pekerjaan tetap jalan,
  lebih lambat. Kode di `src/state/crew.js` dan bagian delegasi di `src/state/game.js`.
- **Pemicu permintaan wilayah (Humas)** — setelah ODC punya feeder, tab **Pemasaran** di data center
  menampilkan kluster rumah yang tercover tiap tiang ODP. Pilih kluster lalu jalankan paket
  **Selebaran** (45 dtk, Rp 250 rb), **Sosmed lokal** (90 dtk, Rp 750 rb), atau **Kampanye**
  (120 dtk, Rp 1,5 jt, tiket +1 rumah). Humas yang menganggur memegang pekerjaan itu dan selesai
  lebih cepat; tanpa Humas pemicu tetap jalan 1,6× lebih lama. Setelah selesai, tiket RT/RW lahir di
  kluster tersebut, bukan di tempat acak. **Kesadaran merek** (0–100) naik +10 per hari selama
  Humas menganggur dan turun 20 tiap pemicu selesai: memperpendek pemicu sampai 25% dan menaikkan
  minat tiket organik sampai 8%. Kode di `src/state/marketing.js`, tes di
  `tests/marketing.test.mjs`.
- **Paket per rumah dan keluhan** — tiap rumah di area tiket mau atau tidak mau berlangganan dan
  meminta paketnya sendiri (balon abu-abu = belum mau, bisa dibujuk dengan promo). Gangguan NOC yang
  dibiarkan membuat ikon di atas rumah berubah dari silang ke wajah kesal lalu marah, dan bila
  tiketnya gagal sebagian pelanggan berhenti berlangganan.

## Menjalankan

```bash
npm install
npm run dev      # server pengembangan
npm run build    # build produksi ke dist/
```

Untuk tiket konfigurasi, jalankan juga backend lab di terminal lain (setelah setup CHR
di `docs/LAB.md`):

```bash
npm run lab          # backend WebSocket di 127.0.0.1:8787
npm run lab:check    # cek koneksi SSH ke CHR
```

Di game, buka terminal (tombol **Terminal** atau tekan 3) lalu `lab connect`. Perintah: `lab list`, `lab start <id>`,
`lab submit`, `lab hint`, `lab reset`, `lab exit`.

Data kota sudah dibakar di `public/data/city.json` lewat `scripts/fetch-osm.mjs`,
jadi game tidak memanggil API OSM saat dimainkan.

### Tampilan dan ikon

Semua ikon fungsional adalah SVG garis satu keluarga (`src/ui/icons.js`); bintang
penilaian memakai `starIcon` (satu-satunya ikon isi) dan teks bintang hanya tersisa
di tooltip/aria. Motif garis sinyal dipakai di layar awal dan empty state antrean.
Tiga tingkat tampilan yang konsisten: Perspektif, Ortho, dan Blueprint (`B`), dengan
tier kualitas Realism (tinggi) dan Rendah (`C`) ditambah penurunan otomatis ke mid.

### Uji tampilan pembangunan

`/?autostart=1&demo=1&build=0.5` membangun jaringan contoh lalu menjeda game dengan satu
tiang ODP dan satu kabel di 50% pengerjaan. Tambahan: `look=node` (kamera ke tiang),
`look=work` (kamera ke kru kabel), `look=panel` (buka panel tiang yang dibangun),
`mode=galian` (kabel contoh lewat galian).

`?autostart=1` tidak membaca atau menulis simpanan dan melewati tutorial
(`&tutorial=1` memaksanya). `?tutorial=reset` membuat tutorial muncul lagi seperti
kunjungan pertama.

Parameter uji lain:

- `?level=N` (1–5) memulai langsung di level N dengan jaringan kosong dan kas level itu.
  Cara cepat menguji kartu tamat dan mode bebas: `?level=5`, atur pelanggan di atas 80, lalu
  selesaikan tujuh hari.
- `?challenge=YYYYMMDD` memakai tantangan harian untuk tanggal itu.
- `?region=pusat|utara|selatan|barat` memilih wilayah data center langsung (melewati kartu pilihan);
  `?team=pembangun|seimbang|responder` memilih tim awal. Dengan `?autostart=1` wilayah tetap Pusat Kota
  dan tim Seimbang.
- `?autostart=1` tidak memakai progres kampanye, mode bebas, maupun tantangan harian.
- `?fog=0` mematikan awan penutup di luar Zona Inti (batas pandang juga dilepas);
  `?fogRadius=900` mengubah radius tampil default 1.250 m.
- Simpanan versi lama (sebelum level) ditolak dengan pesan dan dihapus.

### Data center

Klik data center (POP) untuk masuk. Dashboard punya empat tab: **Dashboard** (ringkasan),
**Pelanggan** (daftar, saring, cari), **Pemasukan** (proyeksi tutup buku, paket, riwayat),
dan **Monitoring** (slot PON OLT, uplink, alarm NOC/SOC, ODC dengan tombol "Lihat di peta").
Simulasi dijeda selama kamu di dalam. Kalau ada kasus unik (badai, serangan ke data center,
alarm, port PON penuh, kas tipis, pencapaian), Pak Antok atau Bu Rina membuka dengan dialog
dulu. Setiap kasus tampil sekali. Uplink, listrik, dan suhu diturunkan dari jam, paket,
pelanggan, dan cuaca, bukan disimpan.

Uji tampilan: `/?autostart=1&demo=1&dc=dashboard|pelanggan|pemasukan|monitoring` membuka
data center dengan pelanggan contoh. Tambahan: `&dccase=storm|noc|soc|cash` menyiapkan kasus
cerita, `&visited=1` melewati sapaan pertama, `&story=0` langsung ke dashboard. `&chain=1`
membangun ODC-2 sebagai sadapan ODC-1 beserta ODP-03; `node .shots/cdp.mjs chain` mengambil
tangkapannya (1280 px peta dan monitoring, 390 px peta).

## Rantai feeder, core, dan sinyal

Feeder bisa berantai: ODC baru menempel ke feeder ODC lain lewat satu tiang
(`sadap ODC-1` menampilkan pilihan tiang, `kabel ODC-2 udara dari ODC-1 di tiang TB-004`).
Hanya bentang dari tiang sadap ke ODC baru yang dibayar. Setiap ODC memakai satu core
per modul splitter, jadi kabel 8/16/48/96 core bisa penuh: terminal `core` menampilkan
`core terpakai/tersedia` per ODC, dan `upgrade ODC-1 48 galian` menaikkan core atau
memindahkan kabel ke bawah tanah di rute yang sama tanpa memutus pelanggan.

Redaman dihitung dari panjang feeder + distribusi + drop, jumlah sadapan (1,5 dB),
splitter, sambungan, dan cuaca untuk kabel udara. Tingkat sinyal terbagi sehat / tipis /
kritis / mati (−20 / −24 / −27 dBm); ODP bersinyal buruk lebih sering kena tiket LOS.
Panel ODC/ODP menampilkan core terpakai, panjang dari data center, dan tingkat sinyal.

Satu feeder yang putus memadamkan seluruh cabang di bawahnya: tiket `feeder putus`
menyebut ODC dan jumlah ODP/pelanggan yang ikut mati (tidak ada tiket terpisah per ODP),
satu `dispatch ODC-x` memulihkan semuanya. Rumah di bawah ODC yang padam tidak bisa
dipasang baru sampai feedernya pulih. Kualitas sinyal sampai ke pelanggan: ODP kritis
berstatus `lambat` di dashboard, keluhan naik lebih cepat, dan tagihan harian dapat
keringanan 35% (link mati tidak ditagih sama sekali). Tabel `Kualitas sinyal` di tab
Monitoring menampilkan Rx, panjang, dan status tiap ODP. `node scripts/tune-signal.mjs`
mencetak sebaran Rx/tingkat rantai 1–5 ODC di tiga cuaca: rantai 1–2 sehat, 3–4 tipis,
5 ODC + badai masuk kritis — di situlah `upgrade` core atau galian mulai terasa.

Antrean tiket di desktop bisa dikecilkan lewat tombol `–` (pilihan diingat, dan antrean
terbuka sendiri saat tiket NOC/SOC masuk).

## Jelajahi POP (interior)

Dari panel POP pilih **Jelajahi POP**, atau berdiri di dekat gedung POP saat mode POV (V) lalu tekan **E**. Di dalam ada ruang server (monitor alarm nyata, PC NOC untuk dashboard, PC Lab untuk terminal CHR) dan lab splice 8 tahap dengan papan kasus latihan.

- WASD jalan, Shift lari, F ganti sudut pandang, E interaksi, V atau Esc keluar.
- Simulasi berhenti selama di dalam. Latihan tidak memberi uang.
- Demo cepat: `?autostart=1&demo=1&pov=interior`. `?pov=off` mematikan fitur ini.
- Mekanik lab splice mengikuti repo [alfiiinur/fo-website](https://github.com/alfiiinur/fo-website) (milik pemilik proyek); dunia 3D-nya ditulis ulang ringkas.
