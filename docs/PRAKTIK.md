# POV Teknisi & POP 3D — rencana integrasi FiberLab 3D

Status: **rencana, belum dikerjakan.** Dokumen ini menjawab satu tujuan:

> Sekarang kamera hanya bisa dari atas. Nanti pemain bisa memilih **POV atas**
> seperti sekarang atau **POV teknisi NOC** seperti di
> [fo-website](https://github.com/alfiiinur/fo-website): ikut naik van ke lokasi,
> melihat opsi perbaikan yang sudah ada, lalu masuk ke dalam **POP** untuk menemui
> ruang server dan lab splicing 3D.

Jadi yang digabung bukan aplikasi Next.js-nya, melainkan **isi 3D-nya**: teknisi,
van, ruang server, dan lab splice. Semua berjalan di kota yang sudah ada, bukan di
diorama terpisah.

### Arahan pengguna (14 Des 2026)

Ini kalimat acuan yang harus tetap terpenuhi oleh rencana ini:

1. POV sekarang hanya dari atas; pemain ingin bisa memilih **POV atas** atau
   **POV teknisi NOC**.
2. Saat ada perbaikan, mobil berangkat ke lokasi; pemain bisa **ikut POV naik mobil
   otomatis** sampai tiba.
3. Di lokasi, pemain melihat dan memakai **opsi perbaikan seperti saat ini**.
4. Lab dari repo GitHub **masuk ke dalam POP server** sebagai ruangan 3D yang bisa
   dimasuki.
5. Saat POV bukan dari atas, tampilannya **seperti repo GitHub** (orang pertama/
   ketiga, jalan, lihat sekitar, berinteraksi).

Kalau ada bagian rencana yang bertentangan dengan lima poin ini, lima poin ini yang
menang.

---

## 1. Bentuk akhir yang dituju

```
Kamera atas (sekarang)  ⇄  POV Teknisi (baru)
                              │
                              ├─ jalan kaki di kota (orang ke-3 / ke-1)
                              ├─ naik van otomatis ke lokasi tiket
                              ├─ tiba → keluar → perbaiki dengan opsi yang ada
                              └─ masuk POP → ruang server + lab splice 3D
```

Tiga hal yang berubah dari rencana sebelumnya:

1. **POV memakai kota yang sama**, bukan scene lapangan buatan. Teknisi berjalan di
   jalan dan trotoar Kebayoran Baru yang sudah dimuat dari OSM.
2. **Van yang sudah ada dipakai ulang.** Pemain bisa ikut di belakang kemudi
   (kamera chase atau dari dalam kabin) sampai tiba, lalu turun.
3. **Lab splice masuk ke dalam POP** sebagai ruangan 3D, bukan overlay. Di dalamnya
   ada ruang server/NOC dan meja kerja 8 tahap dari repo asal.

Kamera atas tetap menjadi mode utama dan default. POV adalah pilihan, bukan
pengganti.

---

## 2. Yang diambil dari repo asal

| Bagian repo asal | Dipakai untuk | Catatan |
| --- | --- | --- |
| `technician.ts` | Avatar teknisi (jalan, lari, kerja) | Port utuh; skalanya sudah ±1,8 m |
| `splice-lab/world.ts` | Lab splice di dalam POP (8 stasiun, alat, tray) | Port utuh; buang TV/gym/dingdong |
| `field/serverRoom.ts` | Ruang server/NOC di dalam POP | Port; monitor membaca data game |
| `three-utils.ts` | Label, penanda lantai, dispose | Sebagian |
| `fiber-data.ts` | 8 tahap, nama alat, kode warna, spesifikasi kabel | Data murni, dipakai lab & materi |
| `npc-data.ts` | Tidak dipakai di MVP | Distrik/NPC ditunda |
| `SpliceLabScene.tsx` | Diambil **mekaniknya** (state machine, kontrol, HUD) | Ditulis ulang vanilla; React dibuang |
| `field/fieldWorld.ts` | Tidak dipakai | Kota asli menggantikan diorama lapangan |
| `field/district.ts` | Tidak dipakai | Terlalu besar; bukan prioritas |
| `CableScene` / `TopologyScene` | Poster/layar di dalam POP (opsional) | Bisa jadi konten diegetik |

Yang **tidak** dibawa: Next.js, React, Tailwind, font Geist, app shell, kalender,
sticky note, TV, gym, tenis meja, dingdong, terminal duplikat, dan angka OPM statis.

Catatan lisensi: repo asal belum punya `LICENSE`. Tambahkan dulu (mis. MIT) dan
sebutkan kreditnya di README proyek ini sebelum berkas disalin.

---

## 3. Keputusan arsitektur

### 3.1 Satu renderer, dua jalur render

- **POV jalan/van** memakai scene kota yang sudah ada (`viewport.scene`) dan
  `viewport.perspCamera`. `CameraRig` dimatikan sementara (`rig.enabled = false`
  dan `rig.update` tidak dipanggil), lalu kamera digerakkan oleh kontroler POV.
  Post-processing, langit, kabut, dan bayangan tetap jalan lewat
  `viewport.render(focus, { dist: 90 })`.
- **Interior POP** memakai `THREE.Scene` + kamera sendiri, tetapi **renderer yang
  sama** (`viewport.renderer.render(scene, camera)`). Tidak ada konteks WebGL kedua,
  tidak ada post-processing di dalam ruangan. Saat keluar, interior boleh disimpan
  di memori (agar masuk lagi cepat) dan di-dispose saat halaman ditutup atau
  kualitas berubah.
- Tidak perlu mengubah `post.js`. `createPost` sudah memegang referensi
  `perspCamera`, jadi memutar/menggeser kamera itu langsung terlihat di composer.
- FOV POV 62° (dari 42°), near plane 0,1 m; dikembalikan saat keluar.

### 3.2 Kontroler POV terpisah

Modul baru `src/pov/`:

| Berkas | Isi |
| --- | --- |
| `index.js` | Buka/tutup POV, pilih konteks (jalan, van, interior), transisi |
| `player.js` | Posisi, yaw/pitch, tabrakan, kecepatan, langkah |
| `camera.js` | Orang ketiga (boom memendek saat menabrak gedung), orang pertama |
| `vanRide.js` | Kamera chase/kabin mengikuti `TechnicianVan` |
| `hud.js` | Prompt interaksi, ETA van, tombol, peta mini, petunjuk |
| `input.js` | Keyboard, mouse/pointer lock, sentuh (joystick + tombol) |

Tabrakan memakai yang sudah ada: `topology.site.inBuilding(x, z, r)` dan daftar
`site.obstacles` (POP, ODC, ODP, tiang). Tidak perlu membuat collision mesh baru.
Gerak memakai sub-langkah ≤15 cm seperti di repo asal, supaya tidak menembus dinding
saat fps rendah.

### 3.3 Van yang sudah ada

`TechnicianVan` (`src/world/vehicle.js`) sudah punya path A*, kecepatan, rotasi, dan
callback tiba. Tambahan kecil:

- `state: 'parked'` agar van tidak langsung hilang setelah tiba selama POV aktif.
- Getter posisi/heading (atau langsung baca `van.group`).
- Opsi `onArrive` yang menunda `resolveNoc` bila pemain ikut POV.

### 3.4 Lab di dalam POP

Interior adalah satu ruangan besar dengan dua zona:

- **Zona NOC/server**: rak OLT/MikroTik/ODF, monitor alarm, AC, UPS. Monitor memakai
  `CanvasTexture` yang menggambar data nyata dari `datacenter.js` (alarm aktif,
  uplink, suhu) saat masuk.
- **Zona lab splice**: meja kerja 8 stasiun dari repo asal (rak kabel, stripping,
  cleaning, cleaver, sleeve, splicer, heater, tray). Alat diambil dan dipakai
  seperti di repo asal. Ada papan kasus latihan (3 kasus dari repo asal) dan PC
  yang membuka lab konfigurasi CHR yang sudah ada.

Pintu masuk dari kota: dekat gedung POP, tekan **E** → fade → interior. Pintu keluar
mengembalikan pemain ke titik yang sama. Selama di dalam, simulasi kota dijeda
(pola `frozen`), sama seperti data center.

### 3.5 Data, simpanan, determinisme

- Preferensi POV (`pov`, `povView`, `povRide`) disimpan di `localStorage` lewat
  `ui/storage.js`, bukan di simpanan game.
- Sesi POV/van/interior tidak disimpan. Memuat ulang mengembalikan ke kamera atas;
  tiket yang sudah di-dispatch tetap diselesaikan otomatis seperti sekarang.
- Statistik latihan masuk `game.stats` (`labSessions`, `labBestSeconds`,
  `labPerfect`, `povRides`). Semua field biasa, aman untuk simpanan lama, tanpa
  menaikkan `SAVE_VERSION`.
- `ticket.payload.onSite` (opsional) hanya penanda UI agar kartu "tiba di lokasi"
  tidak muncul dua kali.
- Tidak ada pemanggilan `game.rng` baru di jalur tiket. Urutan acak lama identik.

---

## 4. Alur pemain

### 4.1 Masuk POV

| Dari | Cara |
| --- | --- |
| Kapan saja | Tombol **POV** di dock kamera atau tombol **V** |
| Data center | Tombol **Jelajahi POP** di dashboard |
| Tiket NOC/feeder | Kartu tiket → **Ikut van** (setelah dispatch) |
| Peta | Panel node POP → **Masuk POP**, panel ODC/ODP → **Kunjungi lokasi** |

Saat pertama masuk dari kamera atas, kamera turun mulus (0,6 dtk) ke titik pemain;
saat keluar, kamera naik kembali ke posisi atas di atas pemain (dist ±220 m).

### 4.2 Ikut van

```
Kirim teknisi (sekarang)
   → toast/panel: "Van berangkat · Ikut van (V) · Lewati"
   → ikut: kamera menempel pada van (chase 6 m di belakang / kabin)
   → selama perjalanan: ETA, tujuan, tombol "Lewati perjalanan"
   → tiba: van parkir, pemain turun di dekat van
   → prompt: "ODP-03 · 18 m · [E] Periksa"
```

- Van tetap memakai jalur jalan A* dan kecepatan yang ada (26 m/s, dikali cuaca).
  Kamera chase diberi peredaman supaya tikungan tidak menyentak.
- Selama menumpang, simulasi tetap berjalan (waktu perjalanan tetap dihitung),
  tetapi pemain tidak bisa membuka Shop/terminal.
- "Lewati" langsung memindahkan kamera ke lokasi tiba tanpa mengubah waktu game.
- Setelah perbaikan, van bisa dipakai **Kembali ke POP** (perjalanan pulang) atau
  pemain langsung menekan **V** untuk kembali ke kamera atas.

### 4.3 Perbaikan di lokasi

Tetap memakai opsi yang ada hari ini, bukan menu baru:

1. Dekat node (≤6 m), prompt **E: Periksa ODP-03** membuka panel tiket/node yang
   sudah ada (diagnosa, status, kirim teknisi, serahkan ke kru).
2. Bila tiket sudah di-dispatch dan van tiba, panel menampilkan tombol
   **Perbaiki sekarang**. Teknisi berlutut di node selama ±4 dtk (animasi kerja),
   lalu `resolveNoc` dipanggil dengan hadiah/SLA/reputasi yang sama seperti sekarang.
3. Bila pemain memilih tidak memperbaiki, menekan **V** menampilkan kartu
   "Selesaikan otomatis dalam 10 dtk" agar tiket tidak menggantung.
4. Tiket feeder memakai alur yang sama di kabinet ODC.

Tidak ada 8 tahap di lapangan pada MVP. Delapan tahap adalah latihan di lab dalam
POP, persis seperti repo asal (di sana kasus lapangan juga hanya "splice ulang"
singkat, bukan 8 tahap).

### 4.4 Di dalam POP

- Ruang server: monitor menampilkan alarm NOC/SOC aktif, uplink, suhu, dan status
  ODC. PC NOC membuka dashboard data center; PC lab membuka lab konfigurasi CHR.
- Lab splice: papan kasus → pilih kasus latihan → 8 tahap → hasil (waktu, kesalahan,
  kualitas) → statistik. Tidak memberi uang, supaya tidak bisa mencetak kas.
- Tombol **Keluar** di pintu atau **V** mengembalikan ke kamera atas di POP.

### 4.5 Kontrol

| Aksi | Keyboard | Sentuh |
| --- | --- | --- |
| Masuk/keluar POV | V | tombol POV |
| Jalan / lari | WASD / Shift | joystick kiri |
| Lihat | mouse (klik untuk pointer lock) | seret sisi kanan |
| Orang ke-1 / ke-3 | F | tombol kamera |
| Interaksi / perbaiki | E | tombol A |
| Lewati perjalanan | X | tombol Lewati |
| Kembali ke atas | V / Esc | tombol V |

Selama POV aktif, handler keyboard peta (`main.js:3111`) langsung `return`; hanya
HUD POV yang mendengar tombol. Saat POV ditutup, kontrol peta kembali normal.
Pengaturan `?pov=off` mematikan seluruh fitur (untuk tes dan mesin tanpa keyboard).

---

## 5. Titik sambung di kode sekarang

| Kebutuhan | Titik |
| --- | --- |
| Mode kamera | `Dock` kamera (`index.html`), `CameraRig` di `render/scene.js` |
| Render utama | `render(dt)` di `main.js:2618`, `viewport.render` |
| Bekukan simulasi | `frozen` di `main.js:2591` |
| Dispatch & van | `dispatchTechnician`/`sendVan` di `main.js:2146,2173` |
| Tiket selesai | `resolveNoc` di `state/game.js:626` |
| Panel tiket NOC | `nocBody` di `ui/panels.js:530` |
| Posisi POP & node | `topology.pop`, `topology.nodes`, `topology.site` |
| Tabrakan | `site.inBuilding`, `site.obstacles` di `state/siting.js` |
| Data center | `openDataCenter`, `dcSnapshot` di `state/datacenter.js` |
| Lab CHR | `openLab` di `main.js:843`, `ui/lab/shell` |
| Simpanan | `GAME_FIELDS` di `state/save.js:18` |
| Uji | `tests/*.test.mjs` (`node:test`, 373 tes lulus saat ini) |

---

## 6. Rencana fase

Setiap fase bisa dirilis sendiri. MVP = Fase 1–3.

### Fase 1 — POV dasar di kota (kecil–sedang)

Tujuan: membuktikan bahwa kota layak dilihat dari ketinggian mata, lalu memasang
kontroler dasarnya. Belum ada van dan belum ada interior.

**Tugas**
- [x] **Spike visual 1 hari**: 3 tangkapan layar di ketinggian 1,7 m (POP, gang
      sempit, ODP di jalan besar) memakai skrip CDP yang ada. Nilai fasad, trotoar,
      bayangan, dan kabut. Bila tidak layak, hentikan dan pakai rencana cadangan
      (site diorama dari repo asal).
- [x] `src/pov/player.js`: posisi, yaw/pitch, kecepatan 2,7/4,4 m/dtk, sub-langkah
      tabrakan (`inBuilding` + obstacle), batas jelajah 140 m dari titik kerja.
- [x] `src/pov/camera.js`: orang ke-3 (boom 3,4 m, memendek bila menabrak gedung)
      dan orang ke-1 (mata 1,62 m); FOV 62.
- [x] `src/pov/technician.js`: port rig teknisi dari repo asal; animasi diam,
      jalan, lari, kerja; bayangan.
- [x] `src/pov/input.js`: WASD, Shift, mouse/pointer lock, sentuh (joystick kiri,
      seret kanan, tombol besar).
- [x] `src/pov/hud.js` + `#pov-hud` di `index.html` + CSS: prompt, tombol,
      petunjuk V/F/Esc, sembunyikan dock/minimap/queue saat POV.
- [x] Integrasi `main.js`: mode kamera baru di dock, tombol V, `rig` berhenti,
      cabang render, transisi masuk/keluar, `?pov=off`.
- [x] Simpan preferensi POV di `ui/storage.js`; reduced motion tanpa goyang kamera.

**Status 14 Des 2026:** Fase 1 selesai. Tangkapan POP, ODP jalan besar, dan gang
sempit ada di `.shots/pov-manual-*`, `.shots/pov-final-*`, dan
`.shots/pov-alley-*`. Kualitas kota diterima; fallback diorama tidak dipakai.
`npm test` 383 lulus dan `npm run build` hijau. FPS ±20% belum diukur formal.

**Acceptance**
Menekan V menurunkan kamera ke belakang teknisi di kota; WASD berjalan, mouse
melihat, F berganti orang pertama/ketiga, V/Esc kembali ke kamera atas. Teknisi
tidak menembus gedung, POP, ODC, ODP, atau tiang. FPS tidak turun lebih dari ±20%
dibanding kamera atas pada 1280 px; 390 px punya joystick dan tombol. Tidak ada
perubahan gameplay, simpanan, atau urutan tiket.

**Risiko**: kualitas kota pada ketinggian mata. Mitigasi: spike di awal; fallback
site diorama; art pass kecil (trotoar, lampu, pohon) hanya bila perlu.

---

### Fase 2 — Ikut van & perbaikan di lokasi (sedang)

Tujuan: alur tiket terasa sinematik tanpa mengubah hasil atau ekonominya.

**Tugas**
- [ ] `TechnicianVan`: `parked`, posisi/heading, `onArrive` yang bisa menunda
      penyelesaian; tidak mengubah perilaku saat tidak ikut POV.
- [ ] `src/pov/vanRide.js`: chase 6 m + kabin, peredaman kamera, ETA, "Lewati".
- [ ] Tombol **Ikut van** di panel tiket/toast setelah dispatch; larangan untuk
      tiket yang didelegasikan atau latihan tutorial.
- [ ] Tiba: van parkir, pemain turun, prompt node terdekat; panel tiket yang ada
      tetap dipakai, ditambah tombol **Perbaiki sekarang** (animasi 4 dtk).
- [ ] Penanganan "tidak memperbaiki": kartu selesai otomatis 10 dtk; van kembali
      atau V ke kamera atas.
- [ ] Statistik `povRides`; `payload.onSite`; tes alur dispatch/arrive/resolve.
- [ ] Verifikasi: tiket NOC dan feeder; hadiah/SLA sama dengan jalur otomatis.

**Acceptance**
Dispatch → ikut van → tiba → turun → E membuka panel → Perbaiki → tiket selesai
dengan hasil yang sama seperti sebelumnya. "Lewati" dan "Selesaikan otomatis"
bekerja; tidak ada tiket menggantung; tidak ikut POV = perilaku lama utuh. Van
tidak hilang saat pemain masih di lokasi.

**Risiko**: kamera van menyentak/ mual. Mitigasi: peredaman, kecepatan kamera
maksimum, opsi kabin, tombol lewati. Simulasi tetap berjalan; jangan menambah waktu
game baru.

---

### Fase 3 — POP interior: ruang server + lab splice (besar)

Tujuan: lab dari repo asal benar-benar bisa dimasuki, bukan overlay.

**Tugas**
- [ ] `src/interior/index.js`: buka/tutup interior, fade 0,5 dtk, spawn/exit,
      bekukan simulasi, simpan scene setelah kunjungan pertama.
- [ ] Port `serverRoom.ts` → `src/interior/serverroom.js`: rak OLT/MikroTik/ODF,
      monitor (CanvasTexture dari `dcSnapshot`), AC, UPS; PC NOC → dashboard,
      PC lab → lab CHR.
- [ ] Port `splice-lab/world.ts` → `src/interior/lab.js`: 8 stasiun, alat, tray,
      animasi kerja; buang TV/gym/dingdong/sofa.
- [ ] Port `technician.ts` dipakai ulang di dalam ruangan (satu rig).
- [ ] `src/state/fiberlab.js`: 8 tahap, nama alat, kode warna (dari
      `fiber-data.ts`), dipakai HUD dan papan kasus.
- [ ] `src/state/lab-session.js`: state machine murni (ambil alat, kerja, salah
      langkah, skor, kualitas, durasi); tanpa DOM/Three; bisa dites.
- [ ] `src/interior/lab-ui.js`: daftar 8 tahap, alat di tangan, prompt, progres,
      log OPM, papan 3 kasus latihan (drop putus, redaman, MM core), hasil.
- [ ] Pintu masuk/keluar di dekat gedung POP (radius 8 m) + tombol **Jelajahi POP**
      di dashboard; jalan kaki di dalam, E berinteraksi, V/Esc keluar.
- [ ] Statistik latihan; tanpa hadiah uang; simpanan aman.
- [ ] Lazy `import()` saat pertama masuk; dispose saat halaman ditutup atau
      kualitas berubah; `webglcontextlost` → kembali ke kamera atas dengan pesan.
- [ ] Kualitas rendah/reduced motion: tanpa bayangan interior, tanpa animasi hias.

**Acceptance**
Dari POP, pemain bisa masuk ke ruangan 3D, berjalan ke rak server dan meja kerja,
melihat monitor berisi alarm nyata, membuka dashboard dan lab CHR lewat PC, lalu
menyelesaikan 8 tahap splicing pada papan kasus. Keluar mengembalikan ke kota di
titik semula; simulasi berhenti selama di dalam; tidak ada uang yang diberikan;
`npm test`, `npm run build`, tutorial penuh, dan simpan/muat lulus; 390 dan 1280 px,
kualitas rendah, serta reduced motion diperiksa.

**Risiko**: port terbesar (lab ±77 KB + server room ±27 KB + kontroler). Mitigasi:
port dunia dulu tanpa hiasan, UI kemudian; interior dimuat lazy; server room boleh
menyusul bila lab sudah enak dipakai. Dua scene di memori: ukur dan dispose bila
perlu.

---

### Fase 4 — Konten & polish (kecil–sedang, opsional)

- [ ] Poster/layar diegetik di POP: struktur kabel 3D (`CableScene`) dan
      perbandingan topologi FTTH/PtP/Ring (`TopologyScene`), dibuka dari layar.
- [ ] Pak Antok/Bu Rina berkomentar saat pertama masuk POV, ikut van, dan masuk lab.
- [ ] Materi tutorial: "POV teknisi", "Naik van", "Lab di POP" (tanpa langkah wajib).
- [ ] Opsional: close-up splice di lapangan (memakai 8 tahap) dan efek kualitas
      sambungan ke redaman — hanya bila Fase 1–3 sudah stabil.
- [ ] Skrip tangkapan `.shots/scenario-pov.mjs`, README, PLAN, demo parameter.

---

## 7. Peta file port

| Berkas asal | Tujuan | Perlakuan |
| --- | --- | --- |
| `lib/splice-lab/technician.ts` | `src/pov/technician.js` | Port utuh |
| `lib/three-utils.ts` | `src/interior/util.js` + `src/pov/util.js` | Label, penanda, dispose |
| `lib/splice-lab/world.ts` | `src/interior/lab.js` | Port utuh, buang hiasan |
| `lib/field/serverRoom.ts` | `src/interior/serverroom.js` | Port; monitor dari data game |
| `lib/fiber-data.ts` | `src/state/fiberlab.js` | Data murni |
| `components/SpliceLabScene.tsx` | `src/state/lab-session.js` + `src/interior/lab-ui.js` + `src/interior/index.js` | Tulis ulang; buang React |
| `lib/field/fieldWorld.ts` | — | Tidak dipakai (kota asli) |
| `lib/field/district.ts` | — | Tidak dipakai |
| `lib/npc-data.ts` | — | Tidak dipakai di MVP |

Aturan port: hapus tipe TS, ganti alias `@/lib` dengan path relatif, pertahankan
komentar, jangan pakai `window` di modul state, jangan bawa kelas Tailwind.

Struktur akhir:

```
src/pov/
  index.js        # buka/tutup, konteks, transisi
  player.js       # gerak & tabrakan di kota
  camera.js       # orang ke-3/ke-1
  vanRide.js      # kamera mengikuti van
  technician.js   # avatar (port)
  input.js        # keyboard, mouse, sentuh
  hud.js          # HUD POV
src/interior/
  index.js        # scene interior, pintu, fade, dispose
  serverroom.js   # ruang NOC (port)
  lab.js          # lab splice (port)
  lab-ui.js       # HUD 8 tahap
  util.js         # label/penanda/dispose
  interior.css    # gaya ruangan & HUD lab
src/state/
  fiberlab.js     # data edukasi
  lab-session.js  # state machine 8 tahap (murni)
tests/
  pov-player.test.mjs
  van-ride.test.mjs
  lab-session.test.mjs
  interior-ui.test.mjs
```

---

## 8. Uji & demo

- Tes murni: gerak/tabrakan (dengan site tiruan), sesi lab (urutan, salah alat,
  skor), transisi van (arrive menunda resolve), HTML HUD (escape, tahap).
- Tes regresi wajib: `delegation`, `tutorial`, `feeder-chain`, `save`,
  `datacenter-ui`, `contrast`, `queue-state`.
- Demo:
  - `?autostart=1&pov=1` — langsung POV di POP.
  - `?autostart=1&pov=van&ticket=noc` — dispatch + ikut van cepat.
  - `?pov=interior` — langsung di ruang server/lab.
  - `?pov=off` — perilaku lama, semua otomatis.
- Skrip `.shots/scenario-pov.mjs`: POV jalan, chase van, tiba, panel perbaikan,
  interior server, lab 8 tahap, 1280 dan 390.

---

## 9. Definisi selesai MVP (Fase 1–3)

1. Kamera bisa berganti antara atas dan POV teknisi tanpa memuat ulang halaman;
   preferensi diingat.
2. Teknisi berjalan di kota asli tanpa menembus gedung; orang ke-1/ke-3 bisa dipilih.
3. Dispatch menawarkan ikut van; perjalanan otomatis sampai lokasi; van parkir;
   pemain turun.
4. Perbaikan memakai panel/opsi yang sudah ada, hasil ekonominya identik dengan
   jalur otomatis, dan tidak ada tiket menggantung.
5. POP bisa dimasuki; di dalamnya ada ruang server dengan monitor nyata, PC NOC,
   PC lab CHR, dan lab splice 8 tahap yang bisa diselesaikan.
6. Simulasi berhenti selama interior, berjalan selama perjalanan van; simpanan lama
   tetap bisa dimuat; urutan acak tiket tidak berubah.
7. `npm test` dan `npm run build` lulus; 390/1280 px, kualitas rendah, reduced
   motion, dan mesin tanpa keyboard (mode otomatis) diperiksa.

---

## 10. Risiko global

| Risiko | Mitigasi |
| --- | --- |
| Kota terlihat datar dari ketinggian mata | Spike Fase 1; fallback site diorama; art pass kecil |
| Kamera menembus gedung/tiang | Boom memendek + sub-langkah tabrakan; uji gang sempit |
| FPS turun saat POV | Batas jelajah 140 m, `dist` bayangan 90, kualitas rendah, tanpa post di interior |
| Dua scene di memori | Interior lazy, dispose saat keluar halaman, ukur RAM |
| Konflik keyboard | POV mengambil alih input; `?pov=off`; tidak ada shortcut baru yang bentrok |
| Simulasi/tiket menggantung saat pindah mode | Auto-selesai 10 dtk; van parkir; `payload.onSite` |
| Van terlalu cepat / mual | Peredaman kamera, opsi kabin, tombol lewati |
| Port lab memakan waktu | Port mekanis dulu, hiasan belakangan; server room menyusul |
| Ikon/glyph repo asal melanggar gaya | Semua glyph diganti `icon()`; uji kontras |
| Nama "lab" bentrok dengan lab CHR | Di UI: "Lab Splice" vs "Lab Konfigurasi"; kode: `interior/lab` |
| Lisensi repo asal | Tambah LICENSE + kredit sebelum menyalin |

---

## 11. Di luar cakupan (sekarang)

- Distrik, NPC jalanan, balai warga, gym, TV, dingdong, sofa, kalender, sticky note.
- Mengendarai van sendiri (van tetap otomatis mengikuti jalur A*).
- Tabrakan dengan lalu lintas/kereta; pemain tidak bisa terluka.
- Menyimpan sesi POV/interior di tengah jalan.
- Close-up splice di lapangan dan efek dB permanen (opsional Fase 4).
- Next.js, React, Tailwind, app shell, deployment Vercel.
- Terminal RouterOS duplikat (PC lab membuka lab CHR yang sudah ada).

---

## 12. Keputusan yang perlu dikonfirmasi

Sampai ada jawaban lain, **paket default** di bawah ini yang dipakai saat Fase 1
mulai. Semua bisa diubah tanpa membongkar arsitektur.

1. **Van**: chase di belakang atau dari dalam kabin? Rekomendasi: chase default,
   kabin bisa dipilih dengan F.
2. **Perbaikan di lapangan**: animasi 4 dtk lalu selesai (rekomendasi), atau
   8 tahap penuh di ODP?
3. **Simulasi saat POV jalan**: tetap berjalan atau dijeda? Rekomendasi: berjalan
   saat jalan/van, dijeda saat interior.
4. **Masuk POP**: lewat pintu saat berjalan kaki (rekomendasi) atau tombol langsung
   dari dashboard? Rekomendasi: keduanya, pintu untuk immersive, tombol sebagai
   jalan pintas.
5. **Ponsel**: joystick + tombol (rekomendasi) atau POV khusus desktop?
6. **Fase 4**: poster kabel/topologi di POP dan close-up splice — sekarang atau nanti?
   Rekomendasi: nanti, setelah Fase 1–3 stabil.

Default yang dipakai bila tidak ada jawaban: chase + kabin (F), perbaikan 4 dtk,
simulasi berjalan saat jalan/van dan dijeda di interior, masuk POP lewat pintu
(dengan pintasan dashboard), ponsel memakai joystick + tombol, Fase 4 ditunda.
