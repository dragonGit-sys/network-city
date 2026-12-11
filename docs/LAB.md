# Lab konfigurasi (Mikrotik CHR)

Game menjalankan perintah RouterOS yang kamu ketik di terminal pada satu Mikrotik CHR
lokal. Backend Node (`npm run lab`) menjadi perantara dan memeriksa hasilnya.

## 1. Pasang VirtualBox dan CHR

1. Pasang VirtualBox (https://www.virtualbox.org).
2. Unduh image **Cloud Hosted Router (CHR)** format VDI dari https://mikrotik.com/download
   (bagian Cloud Hosted Router, "Stable").
3. Buat VM baru bernama `network-city-chr`: Linux/Other 64-bit, RAM 256 MB, pakai disk VDI tadi.
4. Adapter jaringan:
   - Adapter 1: **Host-only Adapter** (biasanya `VirtualBox Host-Only Ethernet Adapter`, jaringan 192.168.56.0/24).
   - Adapter 2 dan 3 (opsional): Internal Network `lab-a`, `lab-b`. Skenario memakai `ether2` ke atas.
5. Nyalakan VM, masuk dengan `admin` (password kosong), lalu atur:

```
/ip address add address=192.168.56.10/24 interface=ether1
/user add name=lab password=lab group=full
/user disable admin
```

Ubah password `lab` bila perlu, lalu samakan lewat `LAB_PASS`. `ether1` dipakai manajemen
dan tidak boleh diubah oleh pemain (dijaga oleh backend).

Pakai RouterOS **7.x**. Sudah diuji di **7.23.7 (long-term)**. Pemeriksa membaca
`print terse` untuk menu daftar, dan `print` biasa (`kunci: nilai`) untuk menu pengaturan
tunggal seperti `/ip dns`, `/ip ssh`, `/tool mac-server`, yang menolak `terse` di RouterOS 7.

## 2. Snapshot baseline

Dengan VM menyala dan konfigurasi di atas selesai, buat snapshot bernama `baseline`
(Machine > Take Snapshot). Setiap tiket konfigurasi memulihkan snapshot ini lebih dulu.

Alternatif dari terminal:

```
VBoxManage snapshot network-city-chr take baseline --live
```

## 3. Pengaturan lokal

Bila nama VM atau IP berbeda dari bawaan, buat file `.env.lab` di akar proyek (tidak
di-commit). Semua script `lab*` membacanya:

```
LAB_VM=Mikrotik-CHR
LAB_HOST=192.168.56.10
LAB_USER=lab
LAB_PASS=lab
LAB_SNAPSHOT=baseline
```

## 4. Uji koneksi dan skenario

```
npm run lab:check            # cek SSH
npm run lab:check -- --reset # juga ukur waktu pemulihan snapshot (±14–25 detik)
npm run lab:verify           # tiap skenario: reset → harus gagal → solusi contoh → harus lulus
```

## 5. Jalankan

```
npm run lab    # backend di ws://localhost:8787
npm run dev    # game; terminal: lab connect
```

Variabel lingkungan (semua opsional): `LAB_HOST`, `LAB_PORT`, `LAB_USER`, `LAB_PASS`, `LAB_VM`,
`LAB_SNAPSHOT`, `VBOXMANAGE`, `LAB_WS_PORT`.

## Catatan

- Lisensi CHR gratis membatasi kecepatan upload ke 1 Mbps. Tidak berpengaruh karena
  penilaian berbasis konfigurasi.
- Bila pemulihan snapshot terlalu lama, alternatifnya memulihkan konfigurasi lewat skrip `/import`.
- Backend hanya untuk lokal. Untuk online dibutuhkan autentikasi, satu VM per pengguna, dan batas laju.
- Backend memakai satu koneksi SSH yang tetap terbuka. RouterOS menolak login yang datang
  beruntun ("All configured authentication methods failed"), jadi satu koneksi per perintah
  tidak bisa dipakai.
- Aturan firewall baru sempat tampil dengan flag `I` (invalid) sesaat setelah dibuat. Itu
  normal; beberapa detik kemudian flag-nya hilang.
- `ether1` tetap menjalankan DHCP client dari baseline, jadi CHR juga punya alamat dinamis
  (mis. 192.168.56.104) di samping 192.168.56.10. Tidak mengganggu lab.
