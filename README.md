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

## Menjalankan

```bash
npm install
npm run dev      # server pengembangan
npm run build    # build produksi ke dist/
```

Data kota sudah dibakar di `public/data/city.json` lewat `scripts/fetch-osm.mjs`,
jadi game tidak memanggil API OSM saat dimainkan.
