# Jaringan Warga — rencana

## Goal and users
Simulator jaringan untuk pemain PC yang suka cerita teknis: kamu mengelola RT/RW net
di satu kecamatan Kebayoran Baru. Kota 3D dibangun dari data OpenStreetMap asli.
"Berfungsi" berarti: satu tiket bisa dibuka, ditangani lewat peta atau terminal,
selesai atau gagal, tertulis di kas/SLA/reputasi, dan sesi berakhir dengan menang/kalah
serta bisa diulang.

## Scope
Di dalam: diorama 3D dari OSM (gedung, jalan, pohon), POP/ODC/ODP/ONT, kabel fiber
berpulsa, tiga jenis kasus (RT/RW net, NOC, SOC), terminal pseudo-CLI, van teknisi
berbasis A* pada graf jalan, ekonomi Rupiah, SLA, reputasi, 7 hari × 4 menit,
layar mulai/panduan/hasil, tata letak desktop dan ponsel.

Di luar (sekarang): multiplayer, sinkron simpanan antar perangkat, audio eksternal, impor OSM langsung
saat bermain, isolasi pengguna untuk lab online. Backend hanya ada untuk lab konfigurasi
lokal (Phase 4); game tetap jalan tanpanya.

## Architecture
- **Three.js r180 + Vite, ES modules** — satu engine, tanpa framework UI tambahan;
  HUD berupa DOM/CSS supaya mudah diakses dan ditata.
- **Data kota**: `scripts/fetch-osm.mjs` menarik Overpass sekali, menyederhanakan
  geometri (Douglas-Peucker), lalu menulis `public/data/city.json` (6.463 gedung,
  1.911 ruas jalan, 693 KB). Atribusi ODbL disimpan di `meta`.
- **Render** (`src/world/city.js`): semua gedung digabung jadi satu `BufferGeometry`
  dengan warna per vertex dan flat shading; jalan sebagai ribbon; pohon `InstancedMesh`.
  Graf jalan dibangun dari titik OSM untuk A*.
- **Model** (`src/state/`): `topology.js` menurunkan POP → ODC → ODP → rumah dari graf
  dan kepadatan gedung; `network.js` menghitung anggaran redaman GPON dan biaya;
  `game.js` memegang uang, SLA, reputasi, tiket, ekonomi harian — tanpa menyentuh DOM.
- **Alur**: `src/main.js` merangkai loop fixed-timestep 20 Hz, picking raycast,
  panel, terminal, dan efek. Event dari model lewat `game.outbox`.
- **Hosting**: statis; `npm run build` menghasilkan `dist/` yang bisa dilayani apa saja.

## Risks and assumptions
- Overpass bisa membatasi permintaan; script punya fallback endpoint dan curl.
  Dataset sudah dibakar ke repo, jadi build tidak butuh jaringan.
- OSM tidak selalu rapi: graf jalan terpecah jadi 269 komponen; hanya komponen
  terbesar (1.899 simpul) yang dipakai untuk ODP dan rute van.
- Angka ekonomi (tarif, biaya material, opex) adalah tuning permainan, bukan harga pasar.
- UI Bahasa Indonesia informal-teknis; perintah terminal tetap Inggris seperti aslinya.

## Phase 1: Inti yang bisa dimainkan
Tujuan: kota OSM tampil, bisa dikelola, satu kasus bisa diselesaikan.
- [x] Scaffold Vite + Three.js, loop fixed-timestep, kamera RTS, shell HUD
- [x] Script OSM + `city.json`, mesh gedung/jalan/pohon dari data asli
- [x] Topologi POP/ODC/ODP/rumah, label 3D, kabel fiber berpulsa
- [x] Simulasi + HUD Indonesia (kas, SLA, reputasi, pelanggan, jam, antrean)
- [x] Kasus RT/RW net: pilih ODP, klik rumah, redaman/biaya, kuota, port
- [x] Menang/kalah (SLA < 55%, kas negatif, hari ke-7) dan mulai ulang

Acceptance: buka preview, tekan "Mulai shift", tiket RT/RW masuk, klik tiket →
kamera ke ODP, klik rumah → kabel tertarik, kas dan pelanggan berubah, panel
menampilkan progres 1/3.

## Phase 2: NOC
Tujuan: gangguan link bisa didiagnosa dan diperbaiki lewat jalan.
- [x] Tiket NOC dengan alarm di ODP (los / latency) dan deadline
- [x] Terminal: `alarms`, `ping`, `traceroute`, `dispatch`, `status`
- [x] Van teknisi mengikuti rute A* di graf jalan, ETA nyata, perbaikan saat tiba

Acceptance: buka tiket NOC, jalankan `alarms`, `ping`, lalu `dispatch`;
van bergerak menyusuri jalan, alarm hilang, kas bertambah.

## Phase 3: SOC dan penyelesaian
Tujuan: serangan punya keputusan bertekanan waktu dan sesi punya akhir yang jelas.
- [x] Tiket SOC dengan 4 pilihan mitigasi dan timer 50 detik
- [x] Efek ekonomi: yang benar memberi upah, yang salah memotong kas dan SLA
- [x] Layar hasil dengan nilai akhir dan tombol mulai ulang
- [x] Tata letak responsif 390 / 768 / 1280 px, kontras teks, reduced-motion

Acceptance: tiket SOC muncul hari ke-2, pilihan tepat menaikkan SLA, pilihan salah
memotong Rp 250.000; hari ke-7 berakhir dengan layar hasil.

## Phase 4: Lab konfigurasi (Mikrotik CHR)
Tujuan: pemain mengetik RouterOS asli di terminal game dan hasilnya dinilai.
- [x] Backend lokal `server/` (WebSocket 127.0.0.1:8787): `LabDriver` (VirtualBox + SSH),
      guard perintah, sesi dengan `sessionId`, `MockDriver` untuk tes
- [x] Terminal async dengan mode lab, pelacakan menu path, `lab connect|status|reset|exit`
- [x] Skenario JSON + pemeriksa berbasis `print terse` (exists/absent/count/before)
- [x] Tiket `config` (hari ke-2+, hanya bila CHR siap), hadiah turun 15% per petunjuk
- [x] Empat skenario: VLAN pelanggan, PPPoE + limit, firewall + urutan aturan, hardening
- [x] Verifikasi dengan CHR sungguhan: RouterOS 7.23.7, keempat skenario lulus lewat
      `npm run lab:verify`, dan alur terminal game → WebSocket → CHR diuji ujung ke ujung
- [x] Interaksi warga lebih hidup (dialog, survei, jadwal pasang, tagihan): kartu dialog
      `src/ui/citizen.js` + alur `src/ui/citizen-flow.js` dengan potret warga procedural,
      logika `src/state/citizens.js` (identitas dari hash id rumah, bukan `game.rng`).
      Tagihan per paket di tutup buku, tunggakan dipilih pemain. Uji tampilan:
      `?autostart=1&demo=1&citizen=request|survey|schedule|status|panel|bill`

Acceptance: `npm run lab` + CHR menyala → indikator "Lab siap" di topbar; tiket konfigurasi
muncul dari hari ke-2; "Buka lab" mereset CHR; `lab submit` lulus menambah kas dan SLA,
tenggat habis memotongnya.

Menuju online: ganti `VirtualBoxDriver` dengan driver satu-VM-per-pengguna, tambahkan
autentikasi di handshake WebSocket, batas laju per sesi, dan kuota reset. Guard dan
protokol (`sessionId`) sudah dipisah untuk itu.

## Phase 5: Animasi pembangunan dan penarikan kabel
Tujuan: pembangunan terlihat nyata. Node naik dari tanah dengan perancah dan kru, tiang berdiri berurutan, kabel ditarik oleh truk dan pekerja, galian terbuka lalu ditutup.

Keputusan: objek yang dianimasikan = ODC, tiang ODP, tiang penyangga biasa, kabel drop ke rumah. Penarikan backbone = pita tumbuh sesuai progres + kru 3D (truk, pekerja, drum kabel); galian = parit terbuka di depan dan ditutup di belakang. Mekanik berubah: ODC/ODP punya waktu bangun nyata (status `building`, BUILD_SECONDS = { odc: 14, odp: 9 }, mudah disetel). Tiang biasa dan drop ke rumah tetap instan secara mekanik (animasi visual ±1 dtk). Animasi mengikuti `game.elapsed` supaya ikut jeda dan kecepatan 2×/3×.

Temuan kode: status node 'plan'|'built' dicek di build.js (ponUsed, networkStats, cablePlan, nearestOdcRoute, startCable), game.js (installHouse), panels.js, main.js (minimap, cableNodeAt, refreshCandidates, showCablePreview, refreshPending), commands.js (core). Status `building` harus lolos di semua tempat itu. `game.works` sudah punya startAt/doneAt/points/poleSpots dan `workProgress().ratio`. Tiang kabel udara baru dibuat di `completeWork`. networkView.js memakai material bersama, jadi animasi naik butuh klon material per node (seperti ghostify). Kabel bisa dibuka bertahap dengan `geometry.setDrawRange` tanpa ubah shader. `runDemo` dan tests/build.test.mjs memakai confirmNode lalu langsung startCable, perlu helper menunggu bangunan selesai.

Arsitektur: logika state bisa dites tanpa WebGL. Matematika animasi murni di `src/world/construction-math.js` (buildStage(ratio), samplePolyline, spotRatios). View di `src/world/construction.js` dipanggil dari networkView.js (klon material + clipping plane, perancah, debu Points, kru prosedural dari kotak/silinder, drawRange, parit). `renderer.localClippingEnabled` diaktifkan di scene.js. Tier `low` dan `prefers-reduced-motion` mematikan debu, kru, clipping.

- [x] Task 1: Mekanik waktu bangun ODC/ODP. Tambah BUILD_SECONDS, game.builds, event `node-building`, penyelesaian di stepGame (status `built` + event `node-built`). ponUsed ikut menghitung ODC yang sedang dibangun. cablePlan, startCable, installHouse, moveNode, cancelPlan menolak node `building` dengan pesan jelas. Panel node `building` menampilkan bar progres + ETA; hint dan toast menyesuaikan. Perbarui runDemo dan tes lama dengan helper menunggu bangunan selesai. Tes: status building + biaya terbayar, kabel/drop ditolak sebelum selesai, aktif setelah BUILD_SECONDS, ikut kecepatan dan jeda, port PON tidak bisa dipesan berlebih, urutan event. Demo: pasang ODP, panel "Dibangun · 9 dtk", lalu aktif dan bisa dikabeli. Tiket RT/RW perlu tambahan waktu seperti pada kabel (ticket.deadline += ...).
- [x] Task 2: Dasar animasi dan bangun node dengan perancah. Buat construction-math.js dan construction.js: klon material per node, clipping plane yang naik, perancah garis, ring progres di tanah, debu, kilau las untuk ODP. Aktifkan localClippingEnabled di scene.js. node-building memulai animasi; node-built menyelesaikan (pulse, lampu status menyala, mesh kembali ke material bersama, klon dibuang). Tes: fungsi matematika. Demo: konfirmasi ODP, tubuh naik dengan perancah dan debu, lampu menyala saat selesai.
- [x] Task 3: Kru bangun node. Truk + 2 pekerja prosedural + kerucut pengaman, parkir dekat node selama `building` lalu pergi. Batasi jumlah kru aktif. Tambah sfx.build() ringan di sfx.js. Tes: pembatas kru dan siklus hidup. Demo: ODC dibangun dengan truk dan pekerja yang hilang setelah selesai.
- [x] Task 4: Tiang penyangga tumbuh. Tiang alat 4 tumbuh ±1 dtk (mekanik tetap instan). Untuk kabel udara, tiap poleSpot berdiri saat kepala kabel melewatinya; serah-terima ke setPoles saat `cable` selesai tanpa kedipan. Tes: urutan rasio tiang menurut posisi di rute. Demo: tiang tumbuh; kabel udara menegakkan tiang berurutan.
- [x] Task 5: Penarikan kabel udara dengan kru. Event `work` membuat visual pekerjaan; tabung kabel dan pita overlay dibuka lewat setDrawRange mengikuti workProgress.ratio. Di ujung: truk keranjang bergerak di rute, drum kabel berputar, pekerja. Saat `cable` selesai visual dibuang dan addBackbone memakai hasil akhir. Warna feeder (biru) dan distribusi (teal) tetap. Tes: pemetaan ratio ke jumlah indeks gambar dan posisi kepala kru. Demo: drag feeder DC → ODC, pita tumbuh diikuti truk, ODC menyala.
- [x] Task 6: Galian: parit terbuka dan tertutup. Parit gelap terbuka di depan kru, ditambal di belakang (dua pita dengan drawRange berbeda), ekskavator kecil dan gundukan tanah di ujung; hasil akhir jalur tambalan seperti addBackbone sekarang. Tes: rentang parit terbuka dan tertutup. Demo: pilih galian, parit terbuka lalu menutup sampai ODP tersambung.
- [x] Task 7: Kabel drop ke rumah tumbuh. addCable membuka tabung drop ±1,2 dtk dengan percikan di rumah; installHouse tetap instan. Tes: rentang gambar drop dan idempoten. Demo: klik rumah teal, kabel tumbuh dari ODP ke atap.
- [x] Task 8: Kualitas, aksesibilitas, dokumentasi. Tier low dan prefers-reduced-motion mematikan debu, kru, clipping (ring progres dan tampilan akhir tetap). Pastikan jeda dan 2×/3× benar. Tambah parameter demo (mis. ?demo=1&build=0.5) untuk melihat kondisi di tengah pembangunan. Perbarui README.md dan teks panduan kontrol. Verifikasi visual di 390px dan 1280px sesuai .mlai/CONVENTIONS.md. `npm test` dan `npm run build` lulus. Demo: satu sesi penuh ODC sampai drop dengan semua animasi, plus tier rendah.

Acceptance: konfirmasi ODC/ODP memulai status dibangun dengan hitung mundur dan animasi naik + kru; node baru aktif setelah selesai. Menarik kabel menampilkan pita tumbuh dengan kru di ujung (udara: tiang berdiri berurutan; galian: parit terbuka lalu ditutup). Drop ke rumah tumbuh. Semua mengikuti jeda dan kecepatan game.

Risiko: waktu bangun mengubah keseimbangan (14 dtk ODC, 9 dtk ODP dari hari 240 dtk), angka mudah disetel. Clipping plane butuh klon material per node, jangan ubah material bersama. Kru/debu membebani GPU lemah, maka ada batas jumlah dan tier low. Verifikasi visual butuh browser.

## Phase 6: Simpan progres dan tutorial simulasi
Tujuan: refresh melanjutkan sesi terakhir; pemain baru dipandu langkah demi langkah sebelum bermain bebas.

Keputusan: simpanan di localStorage (`jaringan-warga:save:v1`), hanya bagian dinamis (game + ODC/ODP/tiang + rumah terpasang); topologi statis dibangun ulang dari city.json dan dicek lewat sidik kota. Tutorial adalah awal shift (hasilnya terbawa), jam/tiket acak/kalah ditahan, tiket latihan tidak memotong apa pun, bonus Rp 2 jt bila selesai.

- [x] Task 1: RNG dengan `getState`, `serializeGame`, `poleSpots` disimpan di feeder/backbone
- [x] Task 2: `restoreGame` + tes (berjalan identik dengan aslinya, data rusak ditolak)
- [x] Task 3: storage.js, autosave, `rebuildView`, kartu Lanjutkan / Mulai baru, van dikirim ulang
- [x] Task 4: `state/tutorial.js` (11 langkah, tiket latihan, `practice-consequence`, lewati/selesai) + tes
- [x] Task 5–7: kartu langkah, modal bergambar, sorotan, penanda 3D, rumah offline saat NOC, 9 SVG
- [x] Task 8: Materi tutorial dari tombol ?, `?tutorial=reset`, dokumentasi, verifikasi browser

Acceptance: kunjungan pertama → "Mulai shift + tutorial" → 11 langkah sampai bonus → shift berjalan; refresh → "Lanjutkan" memulihkan jaringan, kas, dan langkah tutorial.

## Phase 7: Level, penasihat, blueprint, mode bebas, tantangan harian
Tujuan: pemain punya jenjang target, tahu status tiap rumah sekilas, mendapat saran dari tokoh, dan tetap punya hal menantang setelah kampanye.

Keputusan:
- Kampanye 5 level; jaringan, pelanggan, dan kas terbawa antar-level. Bintang bertingkat (target, lalu SLA ≥ 85%, lalu kas akhir). Level gagal diulang dari `levelSnapshot` (simpanan awal level). Angka di `src/state/levels.js`, belum diuji main manusia.
- Simpanan versi 2 (`level`, `mode`, `billing`, `levelSnapshot`); versi 1 ditolak dengan pesan. Transisi yang mengganti seluruh jaringan (ulangi level, mulai lagi mode bebas, coba lagi tantangan) menulis simpanan lalu memuat ulang halaman, karena tampilan 3D tidak punya "reset".
- Blueprint menukar material kota (bukan membangun ulang geometri); otomatis untuk alat 5/6, kunci dengan B.
- Balon rumah: lima jenis, sprite berukuran tetap di layar; prioritas offline > wajah > teal > amber > centang bila melebihi batas.
- Dua penasihat: Pak Antok untuk teknik, Bu Rina untuk warga dan bisnis. Potret SVG buatan skrip (bukan hasil generator AI). Diam selama tutorial.
- Mode bebas tanpa batas hari, kesulitan naik tiap 2 hari, kalah tidak menghapus kampanye, rekor di localStorage.
- Tantangan harian: seed dari tanggal lokal, 10 templat, satu hari game di salinan jaringan, hasil dibuang; autosave mati selama tantangan agar simpanan mode bebas aman.

- [x] Task 1: aturan level di state (levels.js, createGame level/mode, gating tiket, event level-end)
- [x] Task 2: campaign.js, simpanan v2, ulangi level
- [x] Task 3: HUD bintang, chip target, peta level, kartu hasil level
- [x] Task 4: Pak Antok dan Bu Rina (8 SVG, advisor-lines, dialog, kartu tutorial)
- [x] Task 5: balon ikon rumah
- [x] Task 6: mode blueprint
- [x] Task 7: kartu tamat, mode bebas, rekor
- [x] Task 8: tantangan harian
- [x] Task 9: penyatuan, teks Kontrol/hint, dokumentasi, verifikasi browser 1280 dan 390

Acceptance: kunjungan pertama → tutorial di Level 1 → bintang → Level 2 dengan jaringan terbawa → refresh → Lanjutkan; alat 5/6 menyalakan blueprint; rumah peminta berbalon WiFi; memeriksa ODP/rumah memunculkan penasihat yang tepat; level 5 tamat → mode bebas melewati hari ke-7 → tantangan harian memberi bintang dan tidak mengubah jaringan mode bebas.

- [x] Tambahan: pembongkaran tiang, ODP, ODC (refund 40%, penalti pelanggan putus, ODC ditolak bila masih ada ODP, tiang dihitung ulang, kartu konfirmasi, tombol Delete, `tests/demolish.test.mjs`)
Di luar (sekarang): potret hasil generator AI, penyetelan seimbang angka level/kas lewat uji main manusia, sinkron progres antar perangkat.

## Phase 7: Masuk data center (dashboard POP + dialog cerita)
Klik POP membuka dashboard bertab, bukan panel samping. Simulasi dijeda selama pemain di dalam (sama seperti dialog warga). Logika murni di `src/state/datacenter.js`, tampilan di `src/ui/datacenter.js`, alur masuk + dialog di `src/ui/datacenter-flow.js`.
- [x] Dashboard: pelanggan (target level), tagihan harian/ARPU, kas, SLA, "perlu perhatian" (alarm NOC, insiden SOC, tunggakan, PON penuh, kas tipis), paket pelanggan, grafik masuk/keluar per hari, kapasitas
- [x] Pelanggan: daftar dari rumah terpasang (nama/peran dari `citizenFor`, paket, ODP, tagihan, status aktif/putus/lambat/telat bayar), saring dan cari, dibatasi 150 baris
- [x] Pemasukan: masuk/keluar hari ini, proyeksi tutup buku (tagihan - opex), pendapatan per paket, tunggakan, grafik riwayat
- [x] Monitoring + navigasi: slot PON OLT per ODC, uplink, beban jaringan, listrik/suhu, alarm NOC, insiden SOC, kartu ODC (feeder, core, splitter, ODP) dengan tombol "Lihat di peta" yang menutup dashboard dan terbang ke node/tiket
- [x] Dialog cerita tiap masuk bila ada kasus unik (Pak Antok/Bu Rina, potret SVG): kunjungan pertama, serangan SOC ke POP, badai (isi solar genset Rp 250.000 atau andalkan UPS: SLA -2), alarm NOC, port PON penuh, kas tipis, tunggakan, pencapaian pelanggan (5/10/20/35/50/80/120). Satu dialog per masuk, tiap kasus sekali (kunci disimpan di `game.dc`, ikut simpanan)
- [x] Beban uplink, listrik, dan suhu tidak disimpan: diturunkan dari jam, paket, pelanggan, dan cuaca
- [x] Tes: `tests/datacenter.test.mjs` (snapshot cocok dengan `billDay`, prioritas kasus, efek, simpan/muat) dan `tests/datacenter-ui.test.mjs` (HTML tiap tab, escape, filter)
- [x] Verifikasi browser 1280 dan 390 px
Di luar: beban uplink/listrik yang mempengaruhi gameplay (SLA turun saat uplink jenuh), kamera masuk ke interior 3D data center.

## Phase 8: Wilayah data center, kru, paket per rumah, keluhan, tata letak peta
Tujuan: tiap kampanye punya karakter sendiri (lokasi data center), pekerjaan dikerjakan tim bergaji yang bisa direkrut, tiap rumah punya kemauan dan paketnya sendiri, dan keluhan yang dibiarkan berujung pelanggan berhenti.
- [x] Task 1: toast pindah ke tengah atas (tidak menimpa panel); kartu merek + koordinat pindah ke atas peta kanan bawah (`.map-dock`); peta 3 ukuran (–, S, L, `src/ui/map-dock.js`, `minimap.setSize`, simpan di localStorage); antrean naik ke pojok kiri atas. Peta besar mengecil otomatis saat panel terbuka di layar pendek.
- [x] Task 2: 4 wilayah (`src/state/regions.js`: Pusat Kota, Pinggir Utara/Selatan/Barat). Tutorial selalu di Pusat; kartu wilayah muncul setelah tutorial selesai atau dilewati. Pusat memakai jaringan tutorial tanpa bonus; wilayah lain membongkar jaringan tutorial tanpa refund dan memberi bonus kas (Rp 5/6/8 jt). `relocatePop` (topology.js), `chooseRegion` (region-choice.js), `?region=` untuk uji.
- [x] Task 3: modifier wilayah (`regionMods`): harga kabel/tiang, jeda tiket, cuaca, peluang NOC/SOC, permintaan paket cepat. Hanya berlaku setelah wilayah dipilih, bukan di tutorial maupun tantangan harian.
- [x] Task 4: kru (`src/state/crew.js`): 3 paket awal (Pembangun, Seimbang, Responder), 4 skill level 1–3, kandidat, rekrut/berhentikan, gaji bulanan (1 bulan = 5 hari game, menumpuk harian, dibayar penuh saat gajian, proporsional untuk pegawai baru), 3 kru awal masuk opex, laporan keuangan (`game.finance`). Disimpan sebagai field tambahan (tanpa menaikkan versi simpanan).
- [x] Task 5: UI kru: kartu pilih tim, tab Tim dan Keuangan di data center (rekrut, berhentikan, slip gaji, riwayat), toast gajian.
- [x] Task 6: kru Lapangan mempercepat ODC/ODP/kabel (faktor 1,0 / 0,75 / 0,55; tanpa kru bebas x1,6; tutorial netral). Kru terikat ke pekerjaan sampai selesai.
- [x] Task 7: "Serahkan ke kru" di tiket NOC (van kru + perbaikan), SOC (peluang sukses 60/80/95%), konfigurasi (Network Engineer, hadiah 80%, tanpa lab). Hasil acak memakai hash tiket, bukan `game.rng`.
- [x] Task 8: tiap rumah punya kemauan dan paket sendiri (`payload.wishes`); survei menampilkan daftar rumah, bukan memilih satu paket; rumah yang menolak bertanda abu-abu dan bisa dibujuk dengan promo Rp 100 rb (sekali, peluang 55%); tagihan per paket tiap rumah.
- [x] Task 9: keluhan memanas: ikon di atas rumah berubah dari silang (putus) ke wajah kesal (35% tenggat) lalu marah (70%); tiket NOC yang gagal membuat sebagian pelanggan berhenti (reputasi -2 per pelanggan).
- [x] Task 10: penyatuan: penasihat membahas gajian, pelanggan berhenti, dan wilayah; teks Kontrol dan tutorial diperbarui; dokumentasi.
Keputusan: wilayah dipilih sekali per kampanye; kru awal gratis agar level lama tidak berubah drastis (Seimbang level 1 = kecepatan sebelum kru ada); gaji ditampilkan bulanan tetapi dipotong saat gajian tiap 5 hari game; penyerahan tiket tidak memakai `game.rng` supaya urutan tiket tetap.
Di luar (sekarang): penyetelan angka gaji/faktor kecepatan/bonus lewat uji main manusia, animasi kru SOC/konfigurasi di peta (hanya kartu kru dan cincin di data center), kru bergerak di peta untuk semua skill.

## Phase 9: Fondasi visual, ikon, dan komponen (Instrumen NOC)

Tujuan: UI terasa seperti alat kerja operator jaringan, bukan dashboard generik. Warna lebih sedikit tetapi bermakna, ikon satu keluarga, dan hierarki panel jelas. Tidak mengubah layout, gameplay, atau model 3D.

### Keputusan

- **Arah "Instrumen NOC":** grafit netral + teks warm-white. Teal **hanya** untuk status live/jaringan/healthy; amber hanya peringatan; merah gangguan; tombol utama warm-white di atas tinta gelap. Radius 6/10/14. Efek kaca hanya untuk overlay, bukan semua panel.
- **Ikon custom, bukan unicode.** Satu set SVG inline di `src/ui/icons.js`, grid 24, stroke 1,75, ukuran 16/20/24. Tanpa dependensi baru.
- **Token dulu, komponen kemudian.** Semua warna pindah ke `:root`; `--line-strong` yang sekarang dipakai tetapi tidak pernah didefinisikan ikut dibenahi.
- **Bukan redesign.** Layout, alur, teks, dan 3D tidak disentuh. Yang dikerjakan adalah konsolidasi sistem visual.
- **Dikerjakan sebelum Phase 10** supaya tab Pemasaran dan ikon Humas langsung memakai komponen baru, bukan dibangun dua kali.
- **Fase polish terpisah (Phase 11)** untuk layar utama setelah fitur stabil, supaya fase ini tetap terukur.

### Palet awal (mudah disetel di `:root`)

- Netral: `--bg #0b0d0e`, `--bg-2 #121416`, `--surface #171a1c`, `--surface-2 #1f2326`, `--surface-3 #2a2f33`.
- Garis: `--line #31373b`, `--line-strong #454c51`.
- Teks: `--text #ece8df`, `--muted #a3aaa8`, `--muted-dim #767d7b`.
- Semantik: `--live #2fd4c4` (hanya live/jaringan/healthy), `--warn #e8a33d` (hanya peringatan), `--danger #f2675f`, `--config #a99bff` (langka).
- Aksi: tombol utama memakai `--text` sebagai isi dan `--bg` sebagai tinta; tombol sekunder outline. Tidak ada tombol yang memakai warna status.
- Radius: `--r-sm 6px`, `--r-md 10px`, `--r-lg 14px` (turun dari 8/14/22).

### Bukti masalah sekarang

- **58 pemakaian `var(--accent)`** untuk tombol, fokus, link, badge, border, dan status sekaligus — akar kemontonan.
- **88 warna hex hardcoded** di 5.124 baris `styles.css`, padahal token sudah ada.
- **`--line-strong` dipakai 2 kali tetapi tidak didefinisikan** (selalu jatuh ke fallback).
- **19 `backdrop-filter` dan 125 `border-radius`** dengan perlakuan serupa untuk HUD, modal, dock, dan toast → tidak ada hierarki.
- **Ikon unicode campur**: `▦ ☺ ₹ ◉ ⊕ ❚❚ ▶ ★` dengan ketebalan, isi, dan grid berbeda.
- **Dunia 3D hangat, UI dingin cyan** — terasa seperti dua aplikasi berbeda.

### Tasks

- [x] Task 1: Token pass di `styles.css`: palet baru, `--line-strong`, alias semantik (`--live`, `--warn`, `--danger`), skala radius/elevasi/motion. Ganti hex liar dengan token. Tes: tidak ada hex di luar `:root` (kecuali `rgba` overlay), kontras teks AA.
- [x] Task 2: `src/ui/icons.js` berisi ikon SVG inline (grid 24, stroke 1,75): dashboard, pelanggan, pemasukan, monitoring, tim, keuangan, pemasaran, ODC, ODP, tiang, kabel, drop, tiket rtnet/noc/soc/config, jeda/putar, cuaca, kamera, kualitas, suara, blueprint, mata, jam, peringatan, centang, tutup, chevron. Tes: setiap ikon punya `viewBox` dan ukuran konsisten.
- [x] Task 3: Ganti ikon unicode di `datacenter.js`, `hud.js`, `dock.js`, `panels.js`, `level-view.js`, dan avatar kru. Bintang penilaian boleh tetap atau jadi SVG; yang wajib adalah ikon fungsional.
- [x] Task 4: Komponen dan elevasi: HUD datar, dock solid, modal kaca; seragamkan tombol (primary/secondary/ghost/danger), badge, tab, toast, input, dan state fokus. Hapus perlakuan kaca dari panel yang tidak perlu.
- [x] Task 5: Tipografi: Space Grotesk untuk judul/UI, IBM Plex Mono untuk angka, timer, ID, koordinat, dan nilai kas. `font-variant-numeric: tabular-nums` untuk kolom angka.
- [x] Task 6: Satu elemen signature ringan — motif garis sinyal/blueprint di layar awal dan empty state saja, bukan di semua panel. Hormati `prefers-reduced-motion`.
- [x] Task 7: Verifikasi: kontras AA, fokus keyboard terlihat, 390/1280 px, kualitas rendah, dan screenshot ulang lewat skenario `.shots` yang ada. Perbarui README bila screenshot berubah. `npm test` dan `npm run build` lulus.

### Acceptance

Warna status tidak lagi dipakai sebagai dekorasi: teal hanya muncul untuk live/jaringan/healthy, amber hanya untuk peringatan, merah untuk gangguan. Tidak ada ikon unicode yang tersisa sebagai ikon fungsional; semuanya dari `icons.js`. `--line-strong` terdefinisi dan tidak ada hex liar di luar `:root`. Tiga tingkat elevasi terlihat jelas (HUD, dock, modal). Tampilan 390 dan 1280 px tetap terbaca, kontras AA, dan `prefers-reduced-motion` tetap aman. Tidak ada perubahan layout, alur, atau performa yang berarti.

### Risiko

- Sapuan terlalu luas bisa menimbulkan regresi visual. Mitigasi: token dulu, screenshot pembanding per tahap, jangan ubah layout.
- Mengganti aksen bisa melemahkan ikatan dengan kabel 3D. Mitigasi: teal tetap dipertahankan, hanya dipersempit ke status jaringan.
- Set ikon bisa melebar tanpa batas. Mitigasi: batasi ke ikon yang benar-benar dipakai (sekitar 30).
- UI gelap di atas diorama terang bisa kehilangan kontras di ponsel. Mitigasi: uji 390 px dan tier kualitas rendah.

Di luar (sekarang): restyle model 3D, ilustrasi baru, sound design, animasi sinematik, dan tema terang.

## Phase 10: Pemicu permintaan wilayah dan Humas

Tujuan: pemain bisa **memicu** permintaan di kluster rumah yang sudah tercover, bukan hanya menunggu tiket acak. Bangun ODC/ODP → picu wilayah → tiket lahir di sana. Promosi dijalankan skill kru baru **Humas**, dengan biaya waktu dan gaji, bukan sekadar tombol gratis.

### Keputusan

- **Satuan wilayah = kluster RT** (`AREA_RADIUS` 110 m), bukan 4 wilayah data center. Tidak menyentuh `regions.js`; lapisan wilayah tetap seperti sekarang.
- **Pemicu menyalurkan tiket, bukan menambah tiket.** Tiket organik sudah tiap 26–40 dtk dengan `TICKET_LIMIT = 3`. Saat pemicu selesai, sistem mengisi `game.marketing.pendingArea` dan memajukan spawn (`nextSpawn = min(nextSpawn, 2)`); `spawnTicket` memakai area itu lalu menghapus `pendingArea`. Laju tiket total kira-kira tetap, yang berubah hanya lokasinya. Ini pola yang sama dengan `firstOdcReady` (`game.js:904`).
- **Saturasi = cooldown alami.** `pickDemandArea` sudah membuang rumah terpasang dan rumah yang sedang ditangani tiket terbuka. Kluster terkuras setelah dipasang, jadi tidak perlu timer per kluster; pemicu berikutnya wajib memilih kluster lain.
- **Humas = skill ke-5** dengan gaji mengikuti `LEVEL_SALARY` (Rp 1 / 1,8 / 3 jt per 5 hari). **Satu Humas gratis diberikan di akhir tutorial** (cerita Bu Rina). Paket awal tidak diubah supaya balance Level 1 aman.
- **Humas punya efek pasif "kesadaran merek"** supaya tidak jadi kursi kosong: naik pelan saat menganggur, memperpendek durasi pemicu dan sedikit menaikkan minat tiket organik. Turun saat pemicu selesai.
- **Biaya pemicu simbolik** (kas awal Rp 30 jt): yang menjadi trade-off adalah waktu Humas dan gajinya, bukan harga selebaran.
- **Porsi organik tetap besar** (kira-kira 70% organik / 30% pemicu). Pemicu tidak boleh membuat kota terasa sepenuhnya dikendalikan pemain.

### Alur

1. Bangun ODC → feeder → kluster rumah dalam jangkauan jadi **tercover**.
2. Buka data center → tab **Pemasaran**: daftar kluster tercover (jumlah rumah, perkiraan minat, sebaran paket) + kesadaran merek + status Humas.
3. Pilih kluster → **Pemicu**. Humas menganggur terbaik diklaim (`claimCrew('humas', ...)`), biaya keluar, durasi berjalan.
4. Selesai → `pendingArea` diisi, spawn dimajukan, tiket lahir di kluster itu. Humas bebas lagi; kesadaran merek turun.
5. Tiket diproses seperti biasa (survei, ODP, drop). Kluster menyusut; perluas ODC/ODP untuk membuka kluster baru.

### Angka awal (mudah disetel di `src/state/marketing.js`)

- `AREA_RADIUS` 110 m, `DAY_SECONDS` 240, `TICKET_LIMIT` 3, tiket organik 26–40 dtk (yang sudah ada).
- **Pemicu Lv1 Selebaran** — 45 dtk, Rp 250 rb, minat +10%, paket hemat/keluarga.
- **Pemicu Lv2 Sosmed lokal** — 90 dtk, Rp 750 rb, minat +20%, porsi paket ngebut naik.
- **Pemicu Lv3 Kampanye** — 120 dtk, Rp 1,5 jt, minat +25%, `need` +1 (tiket lebih gemuk).
- **Kesadaran merek 0–100** — +10 per hari game saat Humas menganggur (faktor level 1 / 1,5 / 2), −20 tiap pemicu selesai. Efek: durasi pemicu ×(1 − awareness/400) (maksimal −25%) dan minat tiket organik +awareness/12,5 (maksimal +8%).
- Tanpa Humas bebas: pemicu tetap bisa, tetapi memakai `SOLO_FACTOR` (×1,6 durasi) — sama seperti pekerjaan lain.

### Arsitektur dan titik kode

- **Modul baru `src/state/marketing.js`** (murni, tanpa DOM): kesadaran merek, daftar kluster tercover dari `game.topology`, biaya/durasi per level, `startPemicu`/`finishPemicu`, validasi (tercover, ≥4 rumah tersisa, `TICKET_LIMIT`, Humas bebas).
- **`src/state/crew.js`**: `SKILLS.humas`, `SKILL_ORDER` (tambahkan di akhir), `crewSnapshot` sudah generik. Ingat: `rollCandidates` memakai `SKILL_ORDER[h % length]`, jadi urutan kandidat untuk seed yang sama ikut bergeser — perbarui tes rekrutmen.
- **`src/state/game.js`**: `game.marketing` di `createGame`; blok spawn di `stepGame` memakai `pendingArea` lalu menghapusnya; event outbox `marketing`/`pemicu`. `spawnTicket` sudah menerima `opts.area`, tidak perlu diubah bentuknya.
- **`src/state/citizens.js`**: `makeWishes` menerima opsi saluran (`channel`) yang menggeser `WANT_CHANCE` dan `PLAN_SHARE`; harus bisa digabung dengan `fast` wilayah, bukan saling menimpa.
- **`src/state/datacenter.js` + `src/ui/datacenter.js`**: `marketingSnapshot` dan tab **Pemasaran** (kesadaran, Humas, kluster, tombol pemicu, riwayat singkat, "Lihat di peta"). Tab mengikuti pola `TABS`/`BUILDERS` yang ada. Snapshot kluster sudah membawa `sector` dan `locked` (default semua terbuka) supaya update ekspansi nanti tinggal mengisi.
- **`src/main.js`**: aksi pemicu dari tab, kamera ke kluster, dan penanda/lingkaran kluster tercover di peta (opsional, boleh memakai overlay 2D dulu).
- **`src/state/tutorial.js` + `src/ui/tutorial-content.js`**: langkah `pemicu` setelah `feeder`, sebelum `ticket`. `spawnPracticeRtnet` dipanggil setelah pemicu selesai, bukan di awal langkah. Hadiah Humas gratis saat tutorial selesai (bersama bonus Rp 2 jt). Perbarui materi tutorial dan gambar langkah.
- **`src/state/save.js`**: tambah `marketing` ke `GAME_FIELDS`; simpanan lama tanpa `marketing` memakai default aman (awareness 0, tanpa pemicu aktif).
- **`src/state/levels.js`**: tidak berubah. Pemicu tidak mengubah target; hanya memberi kendali lokasi.

### Tasks

- [x] Task 1: `src/state/marketing.js` + `game.marketing` + default di `createGame`/`save.js`. Tes: kesadaran naik/turun, validasi kluster, biaya/durasi per level, simpan/muat.
- [x] Task 2: Humas di `crew.js` (`SKILLS`, `SKILL_ORDER`, snapshot). Tes: kandidat, gaji, `claimCrew`/`freeCrew('humas')`; sesuaikan tes urutan kandidat.
- [x] Task 3: Mekanik pemicu di `game.js`/`marketing.js`: klaim Humas, `pendingArea`, spawn memakai area, `nextSpawn` dimajukan, guard `TICKET_LIMIT` dan area jenuh. Tes: tiket lahir di area pilihan, laju total tidak naik, pemicu ditolak saat penuh/tanpa area.
- [x] Task 4: `makeWishes` menerima saluran promosi; minat dan sebaran paket bergeser sesuai Lv1/2/3 dan tetap menghormati `fast` wilayah. Tes: sebaran, jaminan `need` tetap terpenuhi.
- [x] Task 5: Snapshot `marketingSnapshot` + tab **Pemasaran** di data center (daftar kluster, kesadaran, status Humas, tombol pemicu, riwayat). Tes UI: HTML tiap keadaan, escape, data kosong.
- [x] Task 6: Alur UI di `main.js`: pemicu dari tab, "Lihat di peta" (kamera terbang + ODP disorot; tanpa penanda 2D terpisah), toast hasil. Verifikasi 1280 dan 390 px.
- [x] Task 7: Tutorial: langkah `pemicu` (bisa dilewati), tiket latihan setelah langkah pemicu, hadiah Humas gratis sekali, teks panduan. Tes: urutan langkah, hadiah hanya sekali, tutorial lama tetap bisa diselesaikan.
- [x] Task 8: Penyetelan awal: pemicu tidak mempercepat target level (tiket tetap dibatasi `TICKET_LIMIT`), kesadaran dibatasi 100 dengan efek maksimal. README dan `PLAN.md` diperbarui. `npm test` dan `npm run build` lulus.

### Acceptance

Setelah ODC + feeder, tab Pemasaran menampilkan kluster tercover. Menekan pemicu membuat Humas sibuk selama durasi level-nya; setelah selesai, tiket muncul di kluster itu (bukan di tempat acak), dan jumlah tiket terbuka tidak melewati batas. Laju tiket total kira-kira tidak berubah dibanding sebelum fitur. Pemicu ditolak dengan pesan jelas bila kluster jenuh, belum tercover, tiket penuh, atau tidak ada Humas. Humas Lv2/3 lebih cepat dan lebih kuat; kesadaran merek memperpendek pemicu dan sedikit menaikkan minat tiket organik. Tutorial mengajarkan satu pemicu dan memberi satu Humas gratis. Simpanan memuat kembali pemicu yang sedang berjalan, `pendingArea`, dan kesadaran merek; simpanan lama tetap bisa dimuat.

### Risiko

- Menambah `humas` ke `SKILL_ORDER` menggeser kandidat deterministik; tes dan rasa rekrutmen lama berubah. Mitigasi: tes baru + catat di changelog.
- Kalau pemicu sampai menambah tiket (bukan menyalurkan), target level jadi terlalu mudah. Mitigasi: `pendingArea` + majukan `nextSpawn`, jangan panggil `spawnTicket` tambahan di luar alur spawn normal.
- Kesadaran merek bisa snowball bila tidak dibatasi. Mitigasi: cap 100, efek maksimal −25% durasi / +8% minat, turun tiap pemicu.
- Tab Pemasaran menambah kepadatan UI data center. Mitigasi: satu tab ringkas, detail kluster di daftar, bukan peta penuh.
- Tutorial bertambah satu langkah; onboarding makin panjang. Mitigasi: langkah singkat (pilih kluster → tunggu → tiket), bisa dilewati seperti tutorial sekarang.

Di luar (sekarang): pemicu prospek di area belum tercover (janji pasang dengan risiko reputasi/SLA bila coverage tidak dibangun tepat waktu), animasi 3D penyebaran selebaran, kampanye berdurasi multi-hari, dan Humas yang bergerak di peta.

## Phase 11: Tutup awan dan batas pandang (sekarang)

Tujuan: peta tidak terlihat terlalu lebar saat playtest kampanye. Ini **hanya batas visual**: area di luar Zona Inti ditutup awan, kamera dan minimap dibatasi. Tidak ada ekspansi, rumah baru, atau perubahan simpanan/balance.

### Keputusan

- **Hanya visual.** Tidak menyentuh `topology.js`, `SERVICE_RADIUS`, daftar rumah, tiket, atau simpanan. Data playtest tetap sah.
- **Radius tampil `VIEW_RADIUS = 1250`** (sedikit di luar Inti 1.150 supaya tepi tidak terasa sempit). Bisa diatur lewat `?fogRadius=`.
- **Cloud sea**: bidang besar di ketinggian ±170 m dengan lubang transparan di dalam radius dan noise di luar. Dari kamera default (elevasi 0,9) awan menutup kota luar dan tanah kosong.
- **Batas kamera**: target pan di-clamp ke lingkaran `VIEW_RADIUS`, bukan kotak ±2.400 yang sekarang. `MAX_DIST` tidak diubah.
- **Minimap**: area di luar radius digambar gelap/berawan; `view` tidak perlu diperlebar.
- **Tanpa gameplay gate.** Rumah di luar 1.150 memang sudah tidak ada, jadi tidak ada yang perlu diblokir.
- **`?fog=0`** mematikan awan untuk screenshot/tes. `quality=low` atau `prefers-reduced-motion`: noise statis.

### Visual

- Shader: `d = length(world.xz)`, `edge = smoothstep(R - 60, R + 80, d)`, alpha = `edge × cloudNoise` (dua lapis fbm), warna mengikuti langit/waktu. Plane 12 × 12 km, `transparent`, `depthWrite: false`.
- Tambahkan haze horizon tipis supaya tepi plane tidak terlihat sebagai garis lurus.
- Minimap: clip lingkaran + isi luar dengan pola awan gelap dan outline tipis.
- Kamera rendah (elevasi 0,34) diuji khusus; kalau awan datar belum menutup, tambah dinding awan rendah di radius yang sama.

### Titik kode

- **Baru** `src/world/fog.js`: cloud sea shader, `update()`, `setEnabled()`, `dispose()`.
- **`src/main.js`**: pasang ke scene, update tiap frame, parameter `?fog=0` dan `?fogRadius=`.
- **`src/render/scene.js`**: clamp target ke lingkaran (`setBounds` atau opsi konstruktor).
- **`src/ui/minimap.js`**: mask luar radius.

### Tasks

- [x] Task 1: `src/world/fog.js` + shader + kualitas/reduced-motion.
- [x] Task 2: pasang di `main.js`, update loop, parameter URL.
- [x] Task 3: clamp target kamera ke lingkaran radius.
- [x] Task 4: mask minimap.
- [x] Task 5: verifikasi 390/1280, elevasi minimum, kualitas rendah, `?fog=0`; screenshot `.shots`; `npm test` dan `npm run build`.

### Acceptance

Tampilan default hanya memperlihatkan Zona Inti; di luar radius tertutup awan. Kamera tidak bisa digeser jauh ke area kosong. Minimap ikut ter-mask. `?fog=0` mengembalikan tampilan lama. Tidak ada perubahan pada simpanan, tiket, rumah, atau balance. FPS tidak turun berarti.

### Risiko

- Bidang awan datar tidak menutup saat kamera sangat rendah. Mitigasi: uji elevasi 0,34; tambah dinding awan rendah bila perlu.
- Plane besar bisa terlihat sebagai garis horizon. Mitigasi: ukuran, ketinggian, dan haze.
- Biaya fragment shader di perangkat lemah. Mitigasi: tier rendah memakai noise statis dan satu lapis.

Di luar (sekarang): ekspansi distrik dan gameplay gating — lihat bagian **Update berikutnya**.

## Phase 12: Polish identitas dan verifikasi visual

Tujuan: setelah fitur stabil, rapikan layar yang paling dilihat pemain dan kunci tampilannya. Bukan redesign; hanya penyelesaian dari fondasi Phase 9.

- [x] Audit visual 390/1280 untuk kartu awal, pilih wilayah/tim, tutorial, data center (termasuk Pemasaran), kartu hasil level, dan mode bebas. Perbaiki spacing, perataan, dan teks yang terpotong.
- [x] Finalkan satu elemen signature (motif garis sinyal/blueprint) hanya di layar awal dan empty state.
- [x] Perbarui screenshot `.shots` (diblokir: skrip memakai Chrome Windows; kontras AA, fokus, reduced-motion diuji di `tests/contrast.test.mjs`) dan README; cek kontras AA, fokus keyboard, reduced-motion, dan tier kualitas rendah.
- [x] Pastikan tidak ada ikon unicode tersisa dan tiga tingkat elevasi konsisten di semua layar.

Acceptance: seluruh layar utama bersih di 390 dan 1280 px, tidak ada ikon placeholder, screenshot dokumentasi diperbarui, dan tidak ada regresi layout dari Phase 9–11.

Di luar: ilustrasi/foto hasil generator AI, animasi sinematik, tema terang, dan restyle 3D.

## Phase 13: ODC berantai, upgrade core, dan kualitas sinyal

Tujuan: ODC baru tidak wajib menarik feeder sampai data center. Ia boleh menyadap feeder ODC lain (di ODC-nya atau di tiang feeder udara) dengan tarikan pendek. Harganya: core kabel yang terbatas (bisa di-upgrade), ketergantungan pada ODC hulu, dan sinyal yang melemah di ujung rantai. Redaman menjadi kualitas sinyal yang memengaruhi pelanggan.

### Keputusan (hasil tanya jawab dengan pemilik game)
- Sadapan feeder: titik sadap adalah tiang di feeder udara atau ODC itu sendiri. Feeder galian hanya bisa disadap di ODC-nya.
- Ketergantungan: hulu putus membuat ODC dan ODP di bawahnya ikut mati. Dibuat nyata lewat tiket NOC baru "feeder putus", yang hanya muncul pada ODC yang punya cabang.
- Core: dicatat dan dibatasi. Pilihan kabel feeder 8 / 16 / 48 / 96 core. Ada fitur upgrade core (permintaan tambahan).
- Tiang dipakai bersama antar jalur, dan tarik kabel ikut berubah.
- Redaman menjadi bagian penting: ada tingkat kualitas sinyal yang berdampak ke pelanggan (permintaan tambahan).
- Asumsi: tiap ODC anak tetap memakai port PON OLT sendiri (satu per modul splitter).
- Di luar cakupan: berbagi PON antar-ODC, sadapan di tengah feeder galian, sadapan dari kabel distribusi, perawatan konektor sebagai fitur terpisah, penurunan core atau galian ke udara.

### Temuan kode
- Kunci ada di `sourceAllowed` (`src/state/build.js`): target ODC hanya boleh dari `pop`. Feeder tersimpan di `odc.feeder` (`from`, `points`, `poleSpots`, `meters`, `mode`). Simpanan memakai serialisasi generik, jadi field opsional baru aman **tanpa menaikkan `SAVE_VERSION`**. Default saat dibaca: `trunk = 0`, `cores = 96`, `tap = null`.
- Tiang sudah bisa dipakai ulang (`polePlan`, radius 18 m) dan `recomputePoleUsage` sudah menangani tiang yang dipakai banyak kabel. Belum ada titik sadap, hitungan beban tiang, maupun tampilan "dipakai bersama".
- `fiberToOdp` hanya membaca `odc.feeder.meters`. `fed` tidak pernah menjadi `false`, dan tiket NOC hanya menyasar satu ODP lewat `payload.odpId`.
- Redaman sekarang hanya dipakai di `installHouse` (tolak bila di bawah −27 dBm) dan ditampilkan di panel. Di skala kota ini ia hampir tidak pernah menjadi batas, karena itu dibuat jadi tingkat kualitas sinyal.
- Hook pengaruh ke pelanggan yang sudah ada: cuaca (`weather.js`: `nocBias`, `losBias`), status pelanggan `putus/lambat/telat/aktif` (`datacenter.js`), pemilihan ODP tiket NOC acak seragam (`availableNocOdp`), tutup buku (`billDay`).
- Contoh biaya: feeder udara 1 km ke data center ±Rp 13,2 jt (kabel Rp 6 jt + 24 tiang × Rp 300 rb). Sadapan 200 m dengan kabel 16 core ±Rp 0,8 jt kabel ditambah paling banyak Rp 1,2 jt tiang.

### Rancangan

**Feeder, core, dan sadapan**
- `odc.feeder` mendapat `tap` (`{ kind: 'node' | 'pole', parentId, poleId, x, z }` atau `null`), `trunk` (meter dari data center sampai titik sadap), dan `cores`. `feeder.from` berisi id ODC induk atau `'POP'`. `feeder.meters` tetap panjang tarikan baru, jadi biaya dan tampilan lama tidak berubah. Panjang serat total = `trunk + meters`; `trunk` dihitung dengan memproyeksikan titik sadap ke `feeder.points` induk.
- Anak ODC diturunkan dari data (`feeder.from === id`) ditambah pekerjaan feeder yang sedang berjalan; tidak ada daftar anak yang disimpan.
- Core terbawa sebuah ODC = `splitters` sendiri + core terbawa semua anaknya. Aturan: di tiap ODC pada rantai ke data center, core terbawa ≤ core kabelnya.
- Pilihan kabel feeder 8/16/48/96 core. Harga kabel feeder × 0,55 / 0,7 / 0,85 / 1,0. Default 96 untuk jalur langsung ke data center, 16 untuk sadapan. Semua angka berupa konstanta di `network.js`.
- Tanpa pilihan sumber, `cablePlan` membandingkan data center dengan kandidat sadapan (ODC terbangun dan aktif, ditambah paling banyak tiga tiang feeder udara terdekat per ODC lewat jarak lurus), memilih yang termurah yang sah, dan mengembalikan `alternatives` serta `savings` terhadap jalur ke data center.

**Upgrade core**
- `upgradeFeeder(game, odcId, { cores, mode })` memasang kabel pengganti di rute yang sama. Hanya boleh menaikkan core; mode hanya boleh berubah dari udara ke galian.
- Biaya = kabel baru − 30% nilai kabel lama. Tiang tidak dibeli lagi. Waktu ±70% dari tarikan biasa. Selama pekerjaan kabel lama tetap melayani (tanpa putus); perpindahan terjadi saat selesai.
- Udara ke galian ditolak selama masih ada anak yang menyadap di tiang ODC itu.
- Bila sadapan ditolak karena core penuh, pesan menyebut ODC penyebabnya (`coreBlocker`) dan menawarkan tombol "Upgrade ODC-X ke N core (Rp …)".
- Upgrade ke galian juga memperbaiki sinyal saat cuaca buruk.

**Kualitas sinyal (redaman), modul murni `src/state/signal.js`**
- Sumber redaman: serat 0,35 dB/km, splitter, konektor (sudah ada), **tiap sadapan +1,5 dB**, dan **cuaca di kabel udara**: hujan +0,5 dB/km, badai +1,2 dB/km (angka awal, mudah disetel). Kabel galian tidak terkena cuaca.
- Dua nilai Rx: **Rx rancangan** (tanpa cuaca, dipakai untuk izin pasang) dan **Rx efektif** (dengan cuaca, dipakai untuk efek operasional).
- Tingkat dari Rx efektif (awal): **sehat** ≥ −20 dBm, **tipis** ≥ −24, **kritis** ≥ −27, **mati** < −27.
- Efek ke pelanggan:
  1. Tiket NOC: ODP tipis/kritis lebih sering dipilih (bobot 1 / 2,5 / 5; bila semua bobot sama, kembali ke `pick` biasa supaya urutan acak lama tidak berubah). Gejala lebih sering `latensi`; ODP yang jatuh ke "mati" karena cuaca menghasilkan `los`. Tiket menyimpan `cause: 'redaman'`; jalur yang sama akan terus bermasalah sampai pemain memperbaikinya (upgrade ke galian, sumber lebih dekat).
  2. Tagihan: kompensasi saat tutup buku (tipis ×0,9, kritis ×0,7).
  3. Status dan keluhan: pelanggan tipis/kritis tampil "lambat" di data center, keluhan memanas lebih cepat.
  4. Pemasangan: Rx rancangan < −27 tetap ditolak; tipis dan kritis menampilkan peringatan dan akibatnya.
  5. Diagnosis: `ping`, `traceroute`, `alarms` menampilkan Rx dan packet loss.
  6. Tampilan: panel ODP/rumah/data center menampilkan rincian anggaran redaman (OLT, serat feeder, sadapan, splitter, distribusi, drop, cuaca) dan tabel "Kualitas sinyal" terurut dari yang terburuk.

**Ketergantungan**
- `src/state/dependency.js` (murni): `downstreamOf`, `isLive`, daftar ODC yang sedang putus. `fed` tetap berarti "kabel terpasang".
- Tiket NOC "feeder putus" bertipe `noc` dengan `payload.nodeId` (ODC), `payload.scope = 'feeder'`, dan `payload.odpId` diisi id ODC yang sama supaya kode lama (dispatch, ping, delegasi kru) tetap jalan. Hanya muncul bila ada ODC yang punya cabang; tidak memakai `game.rng` bila tidak ada kandidat. Peluang awal 0,25 dari spawn NOC. Hadiah naik sesuai jumlah ODP terdampak, tenggat sedikit lebih lama.

**Tiang bersama**
- `pole.cables` (jumlah kabel pemakai) dari `recomputePoleUsage`, dipanggil di `startCable`, `completeWork`, `restoreGame`.
- Pilihan sisi jalan otomatis memihak sisi dengan tiang bekas terbanyak bila skor bahu jalan seri (`cableRoute` mengembalikan skor kedua sisi).
- Tombol **Tiang bersama** (`shareExistingPoles` lewat `cableEdits`): radius 30 m, bentang antar tiang ≤ 60 m (`POLE_MAX_SPAN`), tidak menyeberang jalan.
- Pratinjau menandai tiang yang dipakai bersama dan hemat biayanya.

### Tasks

- [x] Task 1: Model feeder, core, dan mesin redaman. `network.js`: `FEEDER_CORE_OPTIONS`/`FEEDER_CORE_PRICE`, `TAP_LOSS`, `WEATHER_DB_PER_KM`, ambang tingkat sinyal, `cableCost(kind, meters, mode, cores)`, `linkBudget` menerima `taps` dan `weather` (panggilan lama menghasilkan angka sama). `build.js`: `alongPolyline`, `childrenOf`, `chainOf`, `coresCarried`, `feederTotal`, `poleOfSpot`, `fiberToOdp` kumulatif; `completeWork` menyimpan `trunk`, `cores`, `tap`, `poleId` per `poleSpot` dengan default untuk simpanan lama. `signal.js`: `rxDesign`, `rxEffective`, `tierOf`, `signalBreakdown`. Tes: `tests/feeder-chain.test.mjs`, `tests/signal.test.mjs`; tes lama tetap hijau. Demo: panel ODC/ODP menampilkan "Core terbawa X/Y" dan rincian anggaran redaman dengan tingkatnya.
- [x] Task 2: Feeder bisa menyadap ODC atau tiang feeder lain (state dan terminal). `sourceAllowed` untuk sumber ODC/tiang, `routeFromPoint` (kunci cache aman), `cablePlan(game, id, { from, tap, cores })` (trunk, alternatives, savings, coreOptions, pemeriksaan core seluruh rantai, penjaga Rx), pemesanan core lewat pekerjaan berjalan, `startCable`/`completeWork` untuk sadapan, `cableEdits` membawa `from`/`tap`/`cores`. Terminal: `kabel ODC-2 udara dari ODC-1 [TB-004] core 16`. Tes: sadapan lebih murah dari ke data center, kabel 8 core menolak core berlebih, modul splitter baru melewati batas core diblokir, siklus ditolak, edit sadapan tersimpan. Demo: ODC-2 ditarik dari tiang ODC-1 lewat terminal; ODP di bawahnya menampilkan Rx kumulatif.
- [x] Task 3: Aturan bongkar dan keamanan rantai. `canDemolish` menolak ODC yang masih punya anak atau pekerjaan feeder anak; `demolishNode` menghapus tiket NOC milik ODC itu; tiang sadap tetap terpakai selama induknya ada. Tes di `demolish.test.mjs` dan simpan/muat dengan rantai serta pekerjaan setengah jalan. Demo: bongkar ODC-1 ditolak, bongkar ODC-2 dulu lalu boleh.
- [x] Task 4: Upgrade core (dan udara ke galian). `upgradeFeeder` dengan `work` bertipe `upgrade`; `completeWork` mengganti `cores`/`mode` dan membebaskan tiang lewat `recomputePoleUsage`; `coreBlocker` dan pesan blokir yang menawarkan upgrade; terminal `upgrade ODC-1 48 [galian]`. Tes: biaya dan waktu, kabel lama melayani selama pekerjaan, hanya naik, udara ke galian ditolak bila ada sadapan di tiangnya, pekerjaan tersimpan, sadapan yang tadinya ditolak jadi sah setelah upgrade. Demo: sadapan diblokir karena kabel ODC-1 penuh, upgrade ke 48 core, sadapan berhasil.
- [x] Task 5: Tiang bersama (sebagian: `pole.cables`, pemakaian ulang tiang, `networkStats.polesShared`, tes). `pole.cables`, pilihan sisi memihak tiang bekas, `shareExistingPoles`, `plan.udara.poles.shared`/`saved`. Tes: tiang bekas dipilih, bentang tidak melebihi batas, tidak menyeberang jalan, biaya turun, edit tersimpan. Demo: jalur kedua sejajar jalur pertama memakai tiang yang sama dan biayanya turun di pratinjau.
- [x] Task 6: Interaksi di peta dan tampilan 3D. Panel ODC: daftar sumber (jarak, biaya, hemat, perkiraan Rx dan tingkatnya), pilihan core, mode, tombol Tiang bersama, bagian Upgrade kabel; aksi `cable-source:*`, `cable-cores:*`, `cable-share-poles`, `cable-upgrade:*`. Drag alat 5 boleh berawal/berakhir di tiang feeder udara (hit-test baru); tooltip memakai core aktual dan menyebut hemat. `networkView.js` membaca `tap` (awal kabel di titik tiang, tinggi 7,3 m), pekerjaan upgrade menampilkan pita tumbuh lalu `removeBackbone`+`addBackbone` bila mode berubah, restore dari simpanan meneruskan `tap`, tiang bersama berwarna berbeda. Parameter demo `?autostart=1&demo=1&chain=1`. Tes logika aksi panel, verifikasi browser 390 dan 1280 px. Demo: tarik ODC-2 ke tiang ODC-1, pratinjau menampilkan hemat, tiang bersama, dan tingkat sinyal; kabel tumbuh dari tiang itu.
- [x] Task 7: Ketergantungan dan tiket "feeder putus". `dependency.js`; `spawnTicket` memilih tiket feeder putus hanya bila ada ODC dengan cabang (urutan acak lama tetap sama); `availableNocOdp`, `installHouse`, status pelanggan, balon offline, lampu 3D memakai `isLive`; audit semua pemakai `payload.odpId` (`main.js`, `commands.js`, `datacenter.js`, `bubbles.js`, `game.js` termasuk dispatch dan delegasi kru); hadiah naik sesuai ODP terdampak. Tes: urutan acak jaringan tanpa rantai identik, seluruh subtree putus, perbaikan lewat dispatch dan delegasi, penalti, tidak ada tiket tanpa cabang. Demo: feeder ODC-1 putus, ODC-2 dan ODP-nya padam, teknisi dikirim, semuanya menyala lagi.
- [x] Task 8: Efek kualitas sinyal ke pelanggan. Bobot pemilihan ODP tiket NOC menurut tingkat; gejala dan penyebab `redaman`; kompensasi di `billDay`; status "lambat" dan percepatan keluhan; `ping`/`traceroute`/`alarms` menampilkan Rx dan packet loss; peringatan di panel tiket/rumah; tabel "Kualitas sinyal" di data center dengan "Lihat di peta". Tes: bobot dan urutan acak identik saat semua sehat, kompensasi benar, tingkat berubah menurut cuaca, penyebab muncul di diagnosis, tiket berulang di jalur yang sama sampai diperbaiki. Demo: rantai ODC-1 ke ODC-3 saat badai menjatuhkan ODP ujung ke kritis dan tiket latensi muncul; upgrade ke galian memperbaikinya.
- [x] Task 9: Informasi dan bahasa permainan. Kartu ODC di data center (hulu, cabang, core terbawa, upgrade), minimap menandai ODC mati, Pak Antok mengomentari sadapan/core penuh/sinyal tipis, catatan singkat di materi tutorial bagian feeder dan drop (tanpa langkah tutorial baru). Tes snapshot dan UI data center, `advisor-lines`. Demo: monitoring menampilkan rantai, alarm feeder putus, dan tabel kualitas sinyal.
- [x] Task 10: Penyetelan, regresi, dan dokumentasi. Skrip penyetelan mencetak sebaran Rx dan tingkat untuk rantai 1 sampai 4 ODC pada cuaca cerah/hujan/badai; setel ambang tingkat, `TAP_LOSS`, rugi cuaca, harga core, peluang feeder putus, kompensasi, dan biaya upgrade. Perbarui `README.md`, `PLAN.md`, skenario `.shots/scenario-chain.mjs` (`node .shots/cdp.mjs chain`). Verifikasi 390 dan 1280 px, kualitas rendah, simpan dan muat. `npm test` dan `npm run build` lulus. Demo: sesi penuh tiga ODC berantai sampai pelanggan terpasang, satu badai menurunkan sinyal, satu feeder putus, satu upgrade, dengan biaya awal jauh lebih rendah daripada semua ODC langsung ke data center.

### Acceptance
ODC baru dapat menyadap feeder ODC lain (di ODC atau tiang feeder udara) dan rencana kabel menampilkan hemat dibanding jalur ke data center. Core kabel dibatasi dan bisa di-upgrade (termasuk udara ke galian). Redaman kumulatif dihitung dari data center, tiap sadapan menambah rugi, dan kualitas sinyal (sehat/tipis/kritis/mati) memengaruhi tiket NOC, tagihan, status pelanggan, dan diagnosis. Feeder putus mematikan seluruh subtree dan harus diperbaiki. Jalur baru memakai tiang bersama dan biayanya turun. Simpanan lama tetap bisa dimuat, jaringan tanpa rantai berperilaku sama seperti sebelum fitur (cuaca cerah, urutan acak identik), dan `npm test` serta `npm run build` lulus.

### Risiko
- Ambang sinyal sangat menentukan rasa permainan. Di skala kota ini rantai pendek hampir selalu sehat; redaman terasa pada rantai panjang dan cuaca buruk (disengaja). Task 10 menyetelnya dengan skrip, angkanya konstanta yang mudah diubah.
- Tiket feeder putus menyentuh banyak tempat yang bergantung pada `payload.odpId`. Mitigasi: audit di awal Task 7 dan tes regresi tiket NOC lama.
- Upgrade ke galian bisa mematahkan sadapan di tiang. Mitigasi: ditolak selama masih ada anak yang menyadap di tiang itu.
- Pemilihan ODP berbobot bisa menggeser urutan acak. Mitigasi: kembali ke `pick` biasa saat semua bobot sama, dan tes urutan identik.
- Pratinjau rute banyak sumber bisa berat. Mitigasi: kandidat dibatasi dan hasil memakai cache rute.
- Sadapan membuat ekspansi jauh lebih murah dan bisa menggeser keseimbangan. Mitigasi: peluang feeder putus, kompensasi, dan harga core disetel di Task 10.

Di luar (sekarang): berbagi PON antar-ODC, sadapan di tengah feeder galian, sadapan dari kabel distribusi, perawatan konektor sebagai fitur terpisah, menurunkan core, dan mengubah galian ke udara.

## Update berikutnya: Ekspansi distrik (belum dijadwalkan)

Tujuan: kota yang luas dipakai bertahap. Pemain mulai di **Zona Inti**; distrik di luar tertutup awan dan tidak bisa dipakai sampai diekspansi. Ekspansi membuka rumah, permintaan, dan jalur kabel baru, lalu awan terbuka dengan animasi. Fondasi cloud sea dari Phase 11 dipakai ulang; yang ditambahkan di sini adalah sektor, gating gameplay, dan pembukaan awan per distrik.

### Konsep

- **Zona Inti = radius 1.150 m dari pusat** (`SERVICE_RADIUS` sekarang), sekitar 3.815 rumah. Terbuka sejak awal supaya tutorial, level, dan simpanan lama tidak berubah.
- **4 distrik luar** di ring 1.150–1.700 m, dibagi kuadran: Timur Laut, Barat Laut, Tenggara, Barat Daya. Masing-masing sekitar 436–752 rumah (total ±2.322). Ini **bukan kecamatan baru**: keempatnya adalah sudut ekstrak Kebayoran Baru yang sama (gedung hanya sampai x ±1.300, z −1.167..1.107). Jalan panjang dari OSM bisa keluar bbox sampai z≈2.783, jadi peta terlihat lebih luas daripada area gedung. Tanah kosong di luar ekstrak tetap di bawah awan; tidak ada gedung baru.
- **Awan menutup distrik terkunci**: bangunan diredupkan/disembunyikan, picking dimatikan, tiket/pemicu/ODC/ODP/drop tidak boleh masuk. Setelah ekspansi, awan membuka sekitar 2,5 dtk dengan tepi noise; minimap ikut bersih.
- **Ekspansi = izin + survei, bukan membangun kabel.** Humas (Phase 10) disurvei 60–105 dtk. Setelah selesai distrik terbuka, lalu pemain membangun ODC/ODP seperti biasa. Tanpa Humas bebas, boleh solo dengan `SOLO_FACTOR` (×1,6).
- **Urutan bebas.** Syarat naik: jumlah pelanggan + kas + waktu Humas. Ekspansi tidak wajib untuk menang level (target lama tetap tercapai di Inti), tetapi memberi ruang tumbuh, ARPU, dan bahan mode bebas.
- **Sektor bersifat geografis**, bukan radial dari data center. Memindahkan POP antar-wilayah tidak mengubah distrik yang sudah terbuka.

### Angka awal (di `src/state/expansion.js`)

| Distrik | Kuadran | Rumah | Biaya | Syarat pelanggan | Survei |
| --- | --- | ---: | ---: | ---: | ---: |
| Inti | r ≤ 1.150 | ±3.815 | — | — | — |
| Timur Laut | x > 0, z ≤ 0 | 579 | Rp 3 jt | 10 | 60 dtk |
| Barat Laut | x ≤ 0, z ≤ 0 | 436 | Rp 4 jt | 18 | 75 dtk |
| Tenggara | x > 0, z > 0 | 555 | Rp 5 jt | 28 | 90 dtk |
| Barat Daya | x ≤ 0, z > 0 | 752 | Rp 6 jt | 40 | 105 dtk |

- `CORE_RADIUS = 1150`, `MAX_RADIUS = 1700`. Rumah = gedung dengan `area` 42–2.000 dan `height` ≤ 30, sama seperti filter sekarang.
- Biaya bersifat simbolik; gate sebenarnya adalah jumlah pelanggan dan waktu Humas. Semua angka mudah disetel.

### Visual dan teknis

- **Masker sektor analitik di shader**: `r = length(world.xz)` + kuadran + uniform `uUnlock[i]` dan `uReveal[i]` (0–1). Tidak perlu tekstur; minimap memakai fungsi murni yang sama, `sectorAt(x, z)`.
- **Cloud plane** di ketinggian ±180 m: dua lapis fbm, alpha hanya di sektor terkunci, drift pelan. `quality=low` atau `prefers-reduced-motion`: statis, tanpa drift. Parameter `?fog=0` mematikan awan untuk screenshot dan tes.
- **Bangunan terkunci**: material kota di-`onBeforeCompile`; fragmen di sektor terkunci diblend ke warna kabut atau di-`discard` (pilih yang paling murah, uji FPS). Pohon dan tiang di bawah awan boleh tetap; jalan diredupkan.
- **Picking**: `main.js` menolak rumah/tiang/lahan di sektor terkunci. `housesNear` untuk pemasangan ODP dan drop difilter. `bubbles.js` tidak menggambar balon di sektor terkunci.
- **Minimap**: `view` diperlebar sampai `MAX_RADIUS`. Sekarang dipotong ke ±1.500/±1.300, jadi distrik selatan akan terpotong bila tidak diperbaiki. Sektor terkunci digambar gelap/berawan.
- **Kamera**: batas lingkaran Phase 11 dilebarkan mengikuti total radius distrik yang sudah terbuka, jadi pemain bisa menjelajah ke distrik baru tanpa membuka seluruh peta.

### Integrasi

- **Phase 10**: `marketingSnapshot` dan daftar kluster sudah membawa `sector`/`locked`; pemicu hanya menawarkan kluster di sektor terbuka. Saat Phase 10 selesai semua masih terbuka, jadi update ekspansi nanti tinggal mengisi.
- **Topologi**: `SERVICE_RADIUS` menjadi `CORE_RADIUS`; pool rumah memakai `MAX_RADIUS`. Tiap rumah mendapat `sector`. Simpanan lama dianggap `unlocked = ['inti']` sehingga perilakunya sama seperti sekarang. `recomputeCoverage` dan statistik hanya menghitung rumah terbuka.
- **Simpanan/level**: `game.expansion = { unlocked, job }` masuk `GAME_FIELDS` dan `levelSnapshot`; ulangi level mengembalikan status ekspansi. Mode bebas dan tantangan ikut.
- **Wilayah data center** (`regions.js`) tidak berubah: pindah POP tidak mengubah sektor.
- **Tutorial**: tidak menambah langkah. Setelah tutorial, Bu Rina memberi dialog sekali saat pelanggan sudah cukup untuk ekspansi pertama.
- **Parameter uji**: `?expansion=all|none`, `?fog=0`, `?district=tl` untuk memulai dengan distrik tertentu.

### Titik kode

- **Baru**: `src/state/expansion.js` (daftar distrik, `sectorAt`, syarat, `startExpansion`/`finishExpansion`), `src/world/fog.js` (cloud plane + shader + reveal), `src/ui/expansion.js` (kartu peta dan status).
- **`src/state/topology.js`**: pool sampai `MAX_RADIUS`, `sector` per rumah.
- **`src/state/game.js`**: gate spawn dan pemicu, `expansion` di `createGame`, event outbox `expansion`.
- **`src/state/build.js`**: tolak ODC/ODP/tiang/kabel/drop di sektor terkunci; `recomputeCoverage` hanya rumah terbuka.
- **`src/state/bubbles.js`**: lewati sektor terkunci.
- **`src/ui/minimap.js`**: view, fog, dan outline distrik.
- **`src/main.js`**: cloud view, aksi ekspansi, picking gate, kamera, parameter URL.
- **`src/state/save.js`**: field `expansion`.
- **`src/ui/datacenter.js`**: kartu "Distrik terbuka x/5" + progres (tanpa tab baru, supaya data center tidak makin padat).
- **`src/ui/advisor-lines.js`** dan `src/ui/tutorial-content.js`: dialog Bu Rina sekali.

### Tasks

- [ ] Task 1: `src/state/expansion.js` + `sectorAt` + syarat. Tes: pembagian rumah deterministik, batas kuadran/radius, simpanan lama default Inti.
- [ ] Task 2: `topology.js` pool sampai `MAX_RADIUS` + `sector` per rumah; perbarui tes yang menganggap 3.815 rumah dan pastikan perilaku Inti identik.
- [ ] Task 3: Gate: spawn/pemicu, ODC/ODP/tiang/kabel/drop, coverage, bubbles, picking. Tes: tidak ada yang bisa dipasang/dipicu di sektor terkunci, tiket tidak pernah menyasar rumah terkunci.
- [ ] Task 4: `game.expansion` + save/restore + `levelSnapshot` + kampanye/mode bebas/tantangan. Tes: simpanan lama, ulangi level, salinan tantangan.
- [ ] Task 5: Cloud shader + peredupan bangunan + animasi reveal + tier rendah/`prefers-reduced-motion` + `?fog=0`. Uji FPS sebelum/sesudah.
- [ ] Task 6: Minimap (view, fog, outline) + kartu ekspansi di peta (syarat, tombol, progres survei Humas) + toast/dialog Bu Rina.
- [ ] Task 7: Kartu status "Distrik terbuka x/5" di dashboard data center dan alasan tombol dinonaktifkan.
- [ ] Task 8: Penyetelan + verifikasi browser 390/1280, kualitas rendah, screenshot `.shots`, README/PLAN. `npm test` dan `npm run build` lulus.

### Acceptance

Saat mulai, hanya Zona Inti yang terlihat dan bisa dipakai; di luar itu awan, tidak bisa diklik, tidak ada tiket/pemicu/ODP. Menekan ekspansi menampilkan syarat; Humas sibuk selama durasi; setelah selesai awan membuka ±2,5 dtk, minimap bersih, rumah baru menjadi calon pelanggan dan bisa dibangun. Simpanan lama tetap hanya membuka Inti dan berperilaku sama seperti sebelum fitur. Ulangi level mengembalikan status ekspansi; kampanye membawanya antar-level. Pemicu dan Pemasaran hanya menampilkan kluster di distrik terbuka. Tampilan 390/1280, kualitas rendah, dan reduced-motion tetap terbaca; FPS tidak turun lebih dari sekitar 10%.

### Risiko

- Memperbesar pool rumah bisa menggeser balance dan tes lama. Mitigasi: default Inti, gate yang ketat, tes baru, dan target level tidak diubah.
- Masker shader dan picking bisa tidak sinkron dengan geometri gabungan. Mitigasi: gate di JS jadi sumber kebenaran; shader hanya visual.
- Cloud plane bisa menutupi kamera, demo, atau screenshot. Mitigasi: `?fog=0` dan tier kualitas.
- Minimap sekarang memotong distrik selatan. Mitigasi: view diperlebar dan diuji 390/1280.
- Ekspansi bisa diabaikan pemain. Mitigasi: dialog Bu Rina, bonus ruang/ARPU, dan rekor mode bebas; target level tidak dipaksa naik dulu.
- Nama bentrok dengan 4 "wilayah data center". Mitigasi: pakai istilah **Distrik** + arah mata angin, bukan "wilayah".

Di luar (sekarang): membangkitkan gedung baru di tanah kosong, ekspansi antar-kota, jalan baru, menaikkan target level agar ekspansi wajib, dan memperluas BBOX OSM ke kecamatan tetangga (perlu fetch ulang `city.json` dan mengubah `cityFingerprint` simpanan).

## Phase 14 (rencana): Shop, bottom bar tiga tombol, antrean bisa diminimalkan, menara SUTET
Status: SELESAI. Semua tugas di bawah sudah dikerjakan dan diuji (`npm test` 373 lulus, build Vite hijau, browser 390/1280 bersih).

Tujuan: bottom bar tidak lagi menampung semua alat. Alat bangun, kabel, dan perangkat masa depan pindah ke Shop supaya hardware/software baru cukup menambah data katalog, tanpa menata ulang bottom bar. Antrean tiket bisa dikecilkan agar tidak menutupi peta.

Keputusan (hasil tanya jawab):
- Shop = katalog alat bangun dengan harga, tab per kategori, item terbuka bertahap menurut level. Setelah memilih item, alat aktif dan item dipasang di peta seperti sekarang (uang keluar saat dipasang).
- Bottom bar tinggal tiga tombol: **Periksa**, **Shop** (tengah), **Terminal**. Pintasan: 1 Periksa, 2 Shop (buka/tutup), 3 Terminal; di dalam Shop angka 1–9 memilih item.
- Kabel dipecah sesuai dunia nyata: feeder FO 96 core (data center ke ODC), distribusi FO 12 core (ODC ke ODP, mengikuti kapasitas ODC), drop FO 1 core (ODP ke rumah).
- Menara SUTET: mahal (±Rp 18 jt, bangun 30 dtk oleh kru Lapangan, bongkar mengembalikan 40%). Sumber listrik: ODC dalam radius ±400 m dari menara jadi memakai listrik jaringan, di luar radius memakai genset (±Rp 200 rb/hari, panel ODC menampilkan "Genset"). Penguat backbone: tiang kabel udara di sekitar menara tidak perlu dibangun (bentang antar menara panjang).
- Level buka: dasar (ODC, ODP, tiang, tiga jenis kabel) di Level 1; menara SUTET di Level 3; semua terbuka di mode bebas dan tantangan.
- LAN Cat5e/Cat6 dan hardware/software: tampil di Shop sebagai item terkunci "Segera" dengan spesifikasi nyata, belum punya efek. Efeknya (mis. keluhan "lambat" pada paket cepat, skenario NOC/SOC) dirancang di rencana lanjutan setelah alurnya terlihat.

Tugas:
- [x] Tugas 1: antrean bisa diminimalkan. Tombol "–" di kepala antrean mengecilkannya jadi chip dengan badge jumlah tiket; klik chip membuka lagi; ukuran diingat (localStorage); terbuka sendiri saat tiket NOC/SOC baru masuk. Hanya desktop (di ponsel antrean sudah berupa sheet). Tes status dan penyimpanan; verifikasi 1280 dan 390 px.
- [x] Tugas 2: katalog Shop (state saja). `src/state/shop.js`: definisi item (kategori, harga dari konstanta yang ada dan modifier wilayah, spesifikasi, syarat buka) dan `shopCatalog(game)` yang mengembalikan item terbuka/terkunci beserta alasannya. Tes: buka sesuai level, mode bebas/tantangan semua terbuka, harga mengikuti wilayah.
- [x] Tugas 3: bottom bar tiga tombol dan panel Shop. Ubah toolbar di `index.html` dan `hud.js`; panel Shop dengan tab (Jaringan, Kabel, Daya, Hardware & Software) dan kartu item; chip "Alat: ODC · Esc batal"; tombol Shop menampilkan alat aktif. Migrasi semua teks "tekan 2/3/5/6" (hint di `main.js`, teks Kontrol di `hud.js`, `sim/commands.js`, `citizen-flow.js`, `panels.js`). Sorotan tutorial (`.tool[data-tool=...]` di `tutorial-content.js`) diganti: sorot tombol Shop lalu kartu item. Tombol "Bangun ODC" di panel node membuka Shop dengan item terpilih. Verifikasi tutorial penuh tetap bisa diselesaikan, 1280 dan 390 px.
- [x] Tugas 4: tiga jenis kabel. Alat "Tarik kabel" dipecah jadi Feeder, Distribusi, Drop. Feeder hanya data center ke ODC, distribusi hanya ODC ke ODP, drop hanya ODP ke rumah; salah sambung memberi pesan jelas. Biaya dan kapasitas memakai konstanta yang ada; G (udara/galian) dan blueprint (`blueprintWanted`) tetap berfungsi. Tes aturan sambungan dan pesan.
- [x] Tugas 5: menara SUTET. Node `tower` (rencana, dibangun, jadi) lewat alur `placeNode`/`confirmNode`/kru Lapangan yang sama; disimpan sebagai field tambahan tanpa menaikkan versi simpanan. Efek: listrik ODC (radius), biaya genset di akhir hari (`endDay` + proyeksi di `datacenter.js`), pengurangan tiang di `polePlan`. Model 3D rangka baja di `networkView.js`, label, penanda blueprint, panel node, bongkar dengan dana kembali 40% (peringatan bila ODC akan jadi genset). Baris Pak Antok di `advisor-lines.js`. Tes: daya dalam/luar radius, biaya genset, pengurangan tiang, simpan/muat, bongkar.
- [x] Tugas 6: penyatuan. README dan PLAN, teks Kontrol dan tutorial, `npm test` dan `npm run build`, verifikasi browser 1280 dan 390 px.

Risiko: Tugas 3 menyentuh tutorial dan banyak teks panduan (paling mungkin menimbulkan regresi; uji tutorial penuh). Angka (harga menara, radius, biaya genset, level buka) adalah tebakan awal dan baru bisa disetel lewat bermain.
Di luar: efek LAN Cat5e/Cat6, hardware/software yang bisa dibeli, skenario NOC/SOC baru dari perangkat tersebut.

## Phase 15 (rencana): POV Teknisi, ikut van, dan POP 3D

Status: **rencana, belum dikerjakan.** Rincian lengkap di [docs/PRAKTIK.md](docs/PRAKTIK.md).

Arahan pengguna yang mengikat rencana ini:
1. Pilih **POV atas** (sekarang) atau **POV teknisi NOC**.
2. Saat ada perbaikan, **ikut POV naik mobil otomatis** ke lokasi.
3. Di lokasi, pakai **opsi perbaikan seperti saat ini**.
4. Lab GitHub **masuk ke dalam POP server** sebagai ruangan 3D yang bisa dimasuki.
5. Saat bukan POV atas, tampilannya **seperti repo GitHub** (orang ke-1/ke-3, jalan,
   lihat sekitar, berinteraksi).

Jika ada bagian rencana yang bertentangan dengan lima poin itu, lima poin itu yang
menang. Keputusan yang belum dijawab memakai default di `docs/PRAKTIK.md` §12.

Tujuan: kamera tidak lagi hanya dari atas. Pemain bisa memilih **POV atas** (sekarang)
atau **POV teknisi NOC** seperti di [fo-website](https://github.com/alfiiinur/fo-website):
jalan kaki di kota, ikut van otomatis ke lokasi tiket, memakai opsi perbaikan yang
sudah ada, lalu masuk ke dalam POP untuk menemui ruang server dan lab splice 3D.
Kamera atas tetap default; POV adalah pilihan.

Keputusan:
- **Kota yang sama, bukan diorama baru.** POV jalan/van memakai `viewport.scene` dan
  `perspCamera`, `CameraRig` dimatikan sementara, post-processing/langit/kabut tetap.
  Tabrakan memakai `topology.site.inBuilding` dan `site.obstacles` yang sudah ada.
- **Interior POP memakai renderer yang sama**, tetapi `THREE.Scene` + kamera sendiri
  (tanpa konteks WebGL kedua, tanpa post). Dimuat lazy saat pertama masuk; dispose
  saat halaman ditutup. Simulasi kota dijeda selama di dalam.
- **Van yang sudah ada dipakai ulang.** Tambah state `parked` dan `onArrive` yang
  bisa menunda `resolveNoc`; kamera chase/kabin mengikuti path A* yang sudah jalan.
  "Lewati" tidak mengubah waktu game.
- **Perbaikan tetap opsi sekarang.** E di node membuka panel tiket/node yang ada,
  lalu tombol **Perbaiki sekarang** menjalankan animasi 4 dtk dan memanggil
  `resolveNoc` dengan hadiah/SLA/reputasi identik. 8 tahap splicing adalah latihan
  di lab dalam POP, bukan di lapangan (sama seperti repo asal).
- **Lab masuk POP.** Port `technician.ts`, `splice-lab/world.ts`, dan `serverRoom.ts`
  ke `src/interior/`; monitor membaca `dcSnapshot`; PC NOC membuka dashboard, PC lab
  membuka lab CHR yang sudah ada. State machine 8 tahap ditulis ulang murni di
  `src/state/lab-session.js` (bisa dites tanpa DOM/Three).
- **Tanpa naik `SAVE_VERSION`.** Preferensi POV di `localStorage`; statistik latihan
  di `game.stats`; `payload.onSite` opsional. Tidak ada `game.rng` baru.
- **Nama:** di UI "POV Teknisi" dan "Lab Splice" (beda dari "Lab Konfigurasi" CHR);
  kode `src/pov/`, `src/interior/`, `src/state/fiberlab.js`, `src/state/lab-session.js`.

Fase:
- [x] Fase 1: spike visual ketinggian mata; kontroler POV (orang ke-3/ke-1, tabrakan,
  sentuh), avatar teknisi, HUD, tombol V, `?pov=off`, preferensi tersimpan.
  *Selesai 14 Des 2026; 383 tes lulus, build hijau. FPS belum diukur formal.*
- [x] Fase 2: ikut van (chase/kabin, ETA, lewati), tiba dan turun, panel perbaikan
  sekarang + tombol Perbaiki 4 dtk, auto-selesai bila ditinggal, van parkir/kembali.
  *Selesai 14 Des 2026; 396 tes lulus, build hijau, skenario browser
  `.shots/scenario-van.mjs` 23/23 di 1280 dan 390 px. Perbaikan di jalan: bug
  `rideTicketId` (POV tidak bisa ditutup), HUD POV tidak bisa diklik
  (`pointer-events`), fokus terminal menelan V/Esc/E, van ganda membatalkan tiket
  pertama. Tambahan: kartu hitung mundur 10 dtk, van pulang ke POP, tombol/tombol X
  Lewati, ETA, demo `?pov=van`. Belum: `vanRide.js` terpisah (logika ride tetap di
  `pov/index.js`), pengukuran FPS formal.*
- [x] Fase 3: interior POP: ruang server (monitor dinding berisi alarm nyata dari
  `dcSnapshot`, PC NOC membuka dashboard, PC lab membuka terminal CHR) + lab splice 8
  tahap + papan 3 kasus latihan (diagnosa OPM, splice, verifikasi); pintu masuk/keluar;
  simulasi beku di dalam; latihan tanpa uang; statistik `labSessions/labBestSeconds/
  labPerfect` di `game.stats` (tanpa naik `SAVE_VERSION`); dimuat lazy
  (`dist/assets/interior-*.js`). Demo `?pov=interior`. Skenario browser
  `.shots/scenario-interior.mjs` lulus di 1280 dan 390 px.
  *Catatan jujur: dunia lab ditulis ringkas di `src/interior/world.js`, bukan port
  utuh `world.ts` repo asal (alfiiinur/fo-website, milik pemilik proyek). Skor kualitas
  (sempurna/baik/cukup, redaman `min(0.15, 0.02+0.015*salah)`) rancangan sendiri, bukan
  dari repo. Belum diukur: FPS, reduced motion di browser, `webglcontextlost` saat di
  dalam POP.*
- [ ] Fase 4 (opsional): poster kabel/topologi diegetik, dialog penasihat, materi
  tutorial, close-up splice lapangan dan efek dB (hanya bila Fase 1–3 stabil).

Acceptance MVP (Fase 1–3): V menurunkan kamera ke teknisi di kota tanpa menembus
gedung; dispatch menawarkan ikut van sampai lokasi; perbaikan memakai panel sekarang
dan hasilnya sama dengan jalur otomatis, tanpa tiket menggantung; POP bisa dimasuki
dan lab 8 tahap bisa diselesaikan; simulasi berhenti di interior dan berjalan selama
van; simpanan lama tetap bisa dimuat; urutan acak tiket tidak berubah; tutorial penuh
tetap selesai; `npm test` dan `npm run build` lulus; 390/1280, kualitas rendah,
reduced motion, dan mode tanpa keyboard diperiksa.

Risiko: kualitas kota pada ketinggian mata (mitigasi: spike di awal, fallback site
diorama, art pass kecil); kamera menembus gedung (mitigasi: boom memendek + sub-langkah
tabrakan); FPS (batas jelajah 140 m, kualitas rendah, interior tanpa post); port lab
besar (mitigasi: mekanis dulu, server room menyusul); konflik keyboard (POV mengambil
alih, `?pov=off`); lisensi repo asal (tambah LICENSE + kredit).

Di luar (sekarang): distrik/NPC, mengendarai van manual, tabrakan lalu lintas,
menyimpan sesi POV, Next.js/React/Tailwind, dan terminal duplikat.

## Phase 16: Perombakan UI (palet jingga, antrean, shop, top bar, pengaturan, minimap POV, cakupan blueprint, ODC pertama)

Status: **rencana, belum dikerjakan.** Melanjutkan Phase 14 (shop, bottom bar, antrean yang bisa diminimalkan) dan Phase 15 (POV teknisi). Catatan penomoran: sebelumnya diusulkan sebagai "Phase 14", tetapi nomor 14 dan 15 sudah dipakai di bawah "Update berikutnya", jadi diberi nomor 16.

Tujuan: UI tidak lagi berkesan generik hijau tosca, antrean dan shop lebih jelas, top bar dan pengaturan lebih ringkas dengan ikon 3D, minimap tetap ada saat POV, blueprint menunjukkan area yang belum tercover, dan ODC pertama memandu pemain ke warga terdekat. Tidak ada perubahan balance selain batas tiket per level.

### Keputusan (hasil tanya jawab dengan pemilik game)
- Warna: aksen UI diganti jingga dan kuning. Teal hanya dipertahankan untuk jalur kabel, lampu ODP, dan elemen peta. Progress dan SLA bar ikut jingga.
- Antrean: Minimize menjadi daftar ringkas satu baris per tiket (avatar atau nama warga, tugas, timer). Tutup menjadi ikon tiket dengan badge jumlah yang menempel di top bar. Label tiket feeder yang "UNDEFINED" diperbaiki. Batas tiket naik bertahap menurut level dan antrean bisa digulir.
- Shop: panel di tengah layar (bukan kanan, supaya tidak menimpa minimap), dengan gambar ikon 3D di setiap kartu.
- Top bar: Kas, SLA, Reputasi, Pelanggan, Level, dan Hari menjadi ikon 3D dengan font kecil. Label pindah ke tooltip.
- Pengaturan: isi dock (cuaca, kamera, kualitas, suara, slider jam) pindah ke ikon roda gigi yang membuka panel dari samping dengan halus. Blueprint menjadi tombol ikon sendiri. Jam, play/pause, dan kecepatan tetap tampil sebagai strip ikon kecil.
- Ikon 3D: SVG semu-3D dari skrip dulu. Bila kurang, dilengkapi render PNG dari model Three.js sebagai lanjutan (bukan bagian phase ini).
- POV: minimap tampil dengan penanda posisi dan arah pemain.
- Blueprint: ODC punya lingkar "area layanan disarankan" ±250 m (konstanta baru `ODC_SCOPE_RADIUS`). Rumah tanpa ODP dalam 90 m dan ODP yang belum tersambung ditandai, dan ODP di luar lingkar ODC diberi peringatan.
- ODC pertama (berlaku di tutorial dan skip tutorial): saat memilih lokasi muncul "N rumah di sekitar"; setelah berdiri muncul klaster warga terdekat dan saran tiang ODP; tiket RT/RW pertama diambil dari klaster terdekat ODC.

### Temuan kode
- Teal berasal dari `--live` (`styles.css:27`) dengan alias `--ok`, `--accent`, `--noc`. Ada ±90 titik pakai di CSS, sebagian literal (`rgba(47,212,196,…)`, hex), ditambah `index.html` (loading, favicon) dan JS (`minimap.js`, `networkView.js`, `vehicle.js`). `--warn`/`--amber` (#e8a33d) sudah ada untuk peringatan.
- Label "UNDEFINED": tiket `type:'feeder'` tidak ada di `TYPE_LABEL`/`TYPE_TONE` (`hud.js:24-25`), dan `AUTO_OPEN_TYPES` (`queue-state.js:12`) tidak memuatnya.
- Batas tiket: `TICKET_LIMIT = 3` (`game.js:62`), dipakai di `game.js:330`, `1035`, `1051` dan `marketing.js:18`. Tidak ada batas per level.
- Antrean: `hud.js` (state minimize), `queue-state.js`, CSS `.queue` dan `.queue-chip` (`styles.css:396-444`). Chip duduk di kiri atas di bawah top bar. Tombol "Tutup" di desktop hanya mengecilkan.
- Shop: `panels.js` (`shopBody`), `state/shop.js` (item tanpa field ikon), CSS `.panel` di kanan dibatasi `--mapdock-h`.
- Aset gambar: SVG statis dari skrip Node (`scripts/make-advisors.mjs`, `make-cover.mjs`) ke `public/img`. Tidak ada utilitas render 3D ke PNG. `icons.js` hanya punya ikon garis.
- Top bar: `.metrics` di `index.html`, diisi `hud.js` (`$('m-money')` dst). Pengaturan: `dock.js`, `#dock`, dan pintasan V/B/C/M di `main.js`.
- POV: minimap disembunyikan CSS (`#app.pov-on .map-dock`, `styles.css:5652`) dan `updateNavigation` langsung `return` saat POV (`main.js:1265`). Minimap belum menggambar posisi atau arah POV.
- Cakupan: `ODP_RADIUS = 90`, `recomputeCoverage`, `reachAt` (`topology.js`). ODC tidak punya radius. Belum ada penanda rumah tanpa cakupan di luar tiket.
- ODC pertama: event `node-built`, `first-odc`, `cable` di `main.js`. `pickDemandArea` mengambil area acak dalam 520 m (`game.js`). `suggestOdcSpot`/`suggestOdpSpot` di `tutorial.js` murni, jadi bisa dipanggil di luar tutorial.

### Rancangan
- **Palet:** token baru `--brand` (jingga) memegang semua aksen UI. `--accent`, `--accent-dim`, `--accent-ink`, `--ok`, `--noc` diarahkan ke palet baru, sedangkan `--live` tetap teal khusus jaringan. `--warn` dibuat lebih kuning supaya tidak sama dengan aksen. Warna per jenis tiket dipilih ulang (RT/RW jingga, NOC kuning, SOC merah, konfigurasi ungu, feeder merah-kuning).
- **Ikon 3D:** `scripts/make-icons-3d.mjs` menulis SVG isometrik dengan gradien dan bayangan ke `public/img/icons/`; `icons.js` mendapat `icon3d(name, { size })`. Daftar: koin, perisai SLA, bintang, orang, piala level, kalender, cuaca; ODC, ODP, tiang, menara, gulungan kabel feeder/distribusi/drop, modul, core, daya, hardware; roda gigi, blueprint, tiket.
- **Antrean:** tiga keadaan `open | compact | closed`; batas tiket menjadi `rules.ticketLimit` (Level 1 dan 2 = 3, Level 3 = 4, Level 4 dan 5 = 5, mode bebas = 6).
- **Shop:** modal tengah dengan kartu bergambar; memilih item menutup modal dan masuk mode pasang di peta.
- **Pengaturan:** panel samping dengan transisi halus; dock menjadi strip ikon; `prefers-reduced-motion` mematikan animasi geser.
- **Cakupan:** modul murni `src/state/coverage.js` menghitung rumah tanpa ODP, klaster rumah (grid), ODP yang belum tersambung, dan ODP di luar lingkar ODC. Hasilnya digambar di blueprint dan dipakai panel ODP serta saran ODC pertama.
- **ODC pertama:** dari `coverage.js` diambil 1 sampai 3 klaster terdekat ODC untuk lingkar jingga, ghost tiang ODP, kartu Pak Antok, dan bias area tiket RT/RW pertama (hanya tiket pertama, tanpa roll acak tambahan).

### Tasks

- [ ] Task 1: Palet jingga dan perbaikan label tiket feeder. Tambah `--brand` dan arahkan `--accent`/`--ok`/`--noc` ke palet baru; `--live` tetap teal untuk jaringan. Ganti literal teal di `styles.css` dan `index.html` (loading, favicon, gradien bar). Pilih ulang warna per jenis tiket. Tambah `feeder` di `TYPE_LABEL`/`TYPE_TONE` (`hud.js`) dan `AUTO_OPEN_TYPES` (`queue-state.js`). Minimap: ODP aktif tetap teal sebagai elemen jaringan; cincin dan bingkai kamera memakai palet baru. Progress dan SLA bar jadi jingga. Tes: penjaga yang menolak literal teal di CSS UI di luar daftar yang diizinkan (jalur dan peta), label tiket feeder, `shouldAutoOpen` untuk `feeder`. Demo: seluruh UI berwarna jingga/kuning, jalur kabel tetap teal, tiket "Feeder ODC-2 putus" berlabel jelas.
- [ ] Task 2: Generator ikon 3D (SVG semu-3D) dan galeri. `scripts/make-icons-3d.mjs` menulis ke `public/img/icons/`; `icon3d(name, { size })` di `icons.js` dengan alt/aria dan fallback ke ikon garis; daftar nama terpusat; halaman uji `?icons=1`. Tes: semua nama punya berkas tidak kosong, nama tak dikenal ditangani, tidak ada ikon tanpa label. Demo: galeri menampilkan semua ikon.
- [ ] Task 3: Top bar ikon 3D. Ubah markup `.metrics` dan CSS dengan id `m-*` dipertahankan; label pindah ke `title` dan `aria-label`; SLA tetap punya bar tipis dan bintang kecil; Hari memakai ikon cuaca; susunan rapi di 390 px. Tes: `hud` untuk teks angka dan aria-label, `.shots/scenario-ui.mjs` diperbarui. Demo: top bar ramping dengan tooltip label lengkap.
- [ ] Task 4: Antrean tiga keadaan. `queue-state.js` mendapat `open | compact | closed` (tersimpan di localStorage dengan migrasi nilai lama). Baris ringkas: avatar atau nama warga (`contactFor`), tugas, timer. Keadaan tertutup = ikon tiket dengan badge di top bar, bukan chip melayang. Tiket NOC, SOC, dan feeder baru membuka antrean dari keadaan tertutup/ringkas bila belum pernah dilihat. Mobile tetap sheet. Tes: transisi, migrasi, auto-open; `.shots/scenario-queuemin.mjs` diperbarui. Demo: kecilkan antrean dan tiket tetap terbaca; tutup dan ikon tiket muncul di top bar dengan badge.
- [ ] Task 5: Batas tiket per level. `levels.js` mendapat `ticketLimit`; ganti `TICKET_LIMIT` di `game.js:330`, `1035`, `1051` dan `marketing.js` dengan `ticketLimitFor(game)` (`TICKET_LIMIT` tetap diekspor sebagai batas dasar untuk tes lama); antrean menggulir bila penuh. Tes: batas per level, tiket latihan tetap dikecualikan, simpanan lama dan Level 1 tidak berubah perilaku. Demo: di Level 3 antrean menampung 4 tiket dan bisa digulir.
- [ ] Task 6: Shop modal di tengah dengan ikon 3D. Render `shopBody` di `#shop-modal` dengan grid kartu (ikon, nama, harga, spesifikasi, kunci level); tab dan pintasan 1 sampai 9 dipertahankan; memilih item menutup modal dan masuk mode pasang; Esc dan klik di luar menutup; ponsel menjadi sheet penuh; field `icon` di tiap item `state/shop.js`. Tes: setiap item punya `icon` valid, urutan tab dan pintasan sama, tes `shop.js` yang ada tetap hijau. Demo: tekan 2, modal muncul di tengah dengan kartu bergambar; pilih ODC, modal menutup, klik peta untuk memasang.
- [ ] Task 7: Pengaturan lewat roda gigi dan strip dock ikon. Strip: jam, play/pause, kecepatan, roda gigi, dan Blueprint (tombol ikon dengan `aria-pressed`). Panel samping meluncur halus berisi slider jam, Live, cuaca, kamera (Perspektif/Ortho/POV), kualitas, suara; handler dan id di `dock.js` dipakai ulang; pintasan V/B/C/M/Space tidak berubah. Sesuaikan `--mapdock-h` dan offset; `prefers-reduced-motion` mematikan animasi geser. Tes: `dock.js` (state tombol dan panel), pintasan keyboard, skenario `.shots` diperbarui. Demo: klik roda gigi, panel meluncur dari samping; Blueprint tetap bisa ditekan langsung.
- [ ] Task 8: Minimap saat POV. Keluarkan minimap dari daftar elemen yang disembunyikan saat `pov-on`; hilangkan `return` di `updateNavigation` untuk minimap dan beri `minimap.update` posisi dan arah POV; gambar penanda (titik + panah arah) dan van bila ada di `minimap.js`; bingkai kamera kota dimatikan saat POV. Baca `src/pov/index.js` dulu untuk nama properti yaw. Tes: fungsi murni penanda POV (koordinat dan sudut), tes `minimap` yang ada tetap hijau. Demo: masuk POV (V), minimap tampil dengan panah arah yang berputar mengikuti pemain, klik minimap tidak merusak kontrol POV.
- [ ] Task 9: Cakupan dan scope area di blueprint. `coverage.js` (murni): rumah tanpa ODP dalam 90 m, klaster dengan grid, ODP belum tersambung, ODP di luar `ODC_SCOPE_RADIUS` (250 m), hasil di-cache dan dihitung ulang saat topologi berubah. `networkView.js`: saat blueprint aktif gambar lingkar scope ODC (garis putus), cincin ODP, zona jingga klaster yang belum tercover (mesh sederhana atau instanced), penanda ODP belum tersambung, dan legenda kecil dengan tombol sembunyikan. Panel ODP memberi peringatan bila di luar scope ODC. Tes: `coverage.test.mjs` (klaster, rumah tanpa cakupan, ODP di luar scope, hasil berubah setelah ODP dipasang) dan performa dengan 3.815 rumah. Demo: tekan B, terlihat lingkar ODC, cincin ODP, dan zona jingga area belum tercover; setelah memasang ODP, zona itu hilang.
- [ ] Task 10: ODC pertama memandu ke warga terdekat. Saat alat ODC aktif, hover menampilkan lingkar scope dan teks "N rumah di sekitar". Saat `node-built` ODC pertama, tampilkan 1 sampai 3 klaster terdekat (lingkar jingga, jumlah rumah, jarak) dan ghost tiang ODP (`suggestOdpSpot`). `pickDemandArea` menerima opsi `near` agar tiket RT/RW pertama diambil dari klaster terdekat ODC (hanya tiket pertama, tanpa roll acak tambahan sehingga urutan acak lama tetap sama). Skip tutorial: kartu singkat Pak Antok ("Warga terdekat ODC-1") dengan tombol "Lihat area" dan `updateHint` diperbarui; tutorial memakai marker yang sama. Tes: area tiket pertama dekat ODC, urutan acak tiket berikutnya tidak berubah, tes tutorial dan `game` tetap hijau, kartu muncul sekali. Demo: pasang ODC pertama tanpa tutorial, klaster warga terdekat tampil dengan saran tiang ODP dan tiket pertama menunjuk ke area itu.
- [ ] Task 11: Penyetelan, regresi, dan dokumentasi. Audit akhir palet (tidak ada sisa teal di UI), kontras teks, dan fokus keyboard. Perbarui skenario `.shots` yang bergantung pada selektor lama (`#queue-chip`, `.metrics`, `#dock`, `[data-sound]`, `[data-blueprint]`). Verifikasi 390 dan 1280 px, kualitas rendah, `prefers-reduced-motion`, simpan dan muat. Perbarui `README.md` dan `PLAN.md`. `npm test` dan `npm run build` lulus. Demo: sesi penuh dari mulai shift sampai ODC pertama, shop, pengaturan, POV dengan minimap, dan blueprint dengan area yang belum tercover.

### Acceptance
UI tidak lagi tosca kecuali jalur kabel, lampu ODP, dan elemen peta. Antrean punya tiga keadaan, label tiket benar, dan batas tiket naik menurut level. Shop berupa modal tengah bergambar. Top bar berupa ikon 3D dengan font kecil. Pengaturan lewat roda gigi dan Blueprint berupa ikon sendiri. Minimap tampil di POV dengan arah pemain. Blueprint menampilkan scope ODC, cincin ODP, dan area yang belum tercover. ODC pertama memandu ke klaster warga terdekat baik dengan maupun tanpa tutorial. Simpanan lama tetap bisa dimuat, urutan acak di luar tiket pertama tidak berubah, dan `npm test` serta `npm run build` lulus.

### Risiko
- Banyak skenario `.shots` dan tes bergantung pada selektor lama. Mitigasi: id lama dipertahankan sebisanya, Task 11 memperbarui sisanya.
- Jingga bisa tertukar dengan peringatan. Mitigasi: `--warn` dibuat lebih kuning dan warna per jenis tiket dipilih ulang di Task 1.
- Ikon SVG semu-3D mungkin terasa kurang "3D". Mitigasi: render PNG dari model Three.js disiapkan sebagai lanjutan, dengan `icon3d` sebagai satu-satunya titik pakai sehingga penggantian mudah.
- Top bar bisa sempit di 390 px. Mitigasi: dites khusus di Task 3.
- Bias tiket pertama bisa mengubah urutan acak. Mitigasi: hanya untuk tiket pertama, tanpa roll tambahan, ada tes urutan.
- Overlay cakupan bisa berat di 3.815 rumah. Mitigasi: klaster dengan grid, hasil di-cache, mesh instanced.

Di luar (sekarang): render PNG dari model Three.js untuk ikon, tema terang, dan perombakan panel lain (data center, dialog warga).
