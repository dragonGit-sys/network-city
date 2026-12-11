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
