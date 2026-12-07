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

Di luar (sekarang): backend, multiplayer, simpan progres, audio eksternal,
impor OSM langsung saat bermain.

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
