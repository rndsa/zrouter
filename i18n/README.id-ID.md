<div align="center">

# ZRouter

**Satu gateway AI buat lu — dan orang-orang yang lu bagi aksesnya.**

Hubungkan Claude Code, Codex, Cursor, Cline, Copilot, dan tool AI lain ke 40+ provider lewat satu endpoint yang kompatibel dengan OpenAI/Anthropic, lalu bagikan aksesnya dengan satu pool key, kuota token, dan batas per-key yang lu kendalikan sendiri.

![Versi](https://img.shields.io/badge/version-1.0.0-red)
[![Lisensi: MIT](https://img.shields.io/badge/license-MIT-blue)](../LICENSE)

<img src="../docs/screenshot.png" alt="Dashboard ZRouter — API Berbagi dengan kuota pool" width="900"/>

<sub>API Berbagi: satu pool key bersama, kuota token bisa diedit, penerima terpantau. Data contoh.</sub>

**[English](../README.md) · Bahasa Indonesia**

</div>

> ZRouter dibangun di atas [9Router](https://github.com/decolua/9router) karya decolua yang berlisensi MIT (mulai dari v0.5.128, digabung dengan upstream v0.5.131), dengan lapisan sharing, governance, dan penjualan manual di atasnya. Lihat [ZRouter vs 9Router](#-zrouter-vs-9router) di bawah.

---

## ✨ Yang ditambahkan ZRouter

### 🔗 Berbagi API key (API Berbagi)
- **Link berbagi** — kasih link ke penerima; mereka dapat key, daftar model dengan tombol tes langsung, dan petunjuk setup dalam satu halaman.
- **Satu pool key bersama** — semua penerima satu link memakai key yang *sama*, jadi saldo yang dikelola cuma satu.
- **Kuota token pool** — atur batas max token per pool (kosong = tanpa batas), pantau terpakai/sisa secara langsung, reset pemakaian kapan saja. Pool yang habis membalas `429` yang jelas.
- **Penerima terpantau** — siapa yang klaim link, dari IP mana, kapan terakhir aktif (aktif = memakai key dalam 24 jam terakhir).
- **Domain Berbagi, dua pilihan** — link penerima bisa di domain router itu sendiri, atau di domain berbagi terpisah yang dashboard-nya membalas `404` dan hanya `/share` + `/v1` yang bisa diakses.

### 🛡️ Governance per-key
- **Batas per key** — per jam, per hari, RPM, concurrency, dan masa berlaku, ditegakkan saat request masuk.
- **Key pribadi** — tandai key sebagai pribadi dan key itu tidak akan pernah bisa dibagikan: tidak ada tombol berbagi, pembuatan link diblokir, link yang sudah ada berhenti bekerja sampai tandanya dicabut.
- **Allowlist model** — batasi key (atau satu pool berbagi) ke model yang persis lu pilih.

### 💬 Kendali System Prompt
- **Injeksi berlapis** — system prompt global, per-model, dan per-key digabung dengan urutan yang jelas (client → global → per-model → per-key).
- **Alias** — terbitkan model dengan nama alias yang membawa aturan prompt-nya sendiri; nama model aslinya tetap bersih, dan `/v1/models` hanya menampilkan alias ke key yang berhak.

### 🛒 Market manual
- **Meja jualan khusus pemilik** — buat paket (model, kuota, batas, prompt), terbitkan key pembeli secara manual, jeda/cabut, dan lihat ringkasan penjualan. Tanpa etalase publik, tanpa payment gateway: lu jualan dengan cara lu sendiri, ZRouter yang mengelola key-nya.

### 📊 Angka yang jujur
- **Context length asli** — context window yang ditampilkan tiap model adalah angka otoritatif, bukan tebakan generik; kalau provider tidak menerbitkannya, ZRouter tidak menampilkannya daripada mengarang.
- **Estimasi usage provider diam** — provider yang melaporkan usage `0/0` tetap tercatat (diestimasi dari request + respons penuh, termasuk argumen tool-call dan reasoning), jadi log, tes di halaman berbagi, dan kuota pool tetap jalan. Usage asli provider selalu menang.
- **Waktu pemakaian Asia/Jakarta** — batas hari, rollup harian, label grafik, dan log mengikuti WIB, bukan jam UTC server.

### 🧩 Provider & routing
- **40+ provider warisan upstream** — langganan OAuth, free tier, dan provider API-key, dengan penghemat token RTK dan combo auto-fallback.
- **SubQ dan Nous bawaan** — SubQ Savant dengan context aslinya 4.000.000 token, dan katalog Nous sebagai provider kelas satu.
- **Combo** — rantai fallback berurutan; tiap anggota mempertahankan context length aslinya sendiri.

### 🎨 Antarmuka
- **Dashboard glassmorphism** di atas background anime, tema gelap terkunci, shadow medium.
- **Aksen mengikuti lu** — pilih warna aksen dan logo, tint background, serta highlight-nya mengikuti secara langsung.
- **UI Bahasa Indonesia penuh** (i18n tetap ada untuk bahasa lain), label pendek dan polos.
- **CLI rebrand** — nama ZRouter di mana-mana, konfigurasi 9Router lama tetap bisa dibaca.

<img src="../docs/screenshot-usage.png" alt="Analitik pemakaian ZRouter" width="900"/>

<sub>Pemakaian: request, token, topologi, dan aktivitas terbaru. Data contoh.</sub>

---

## ⚖️ ZRouter vs 9Router

ZRouter mulai dari **9Router v0.5.128** (lalu digabung dengan upstream **v0.5.131**) dan mempertahankan fondasi MIT-nya: penghemat token RTK, combo auto-fallback, terjemahan format, pelacakan kuota, dan katalog 40+ provider semuanya dari upstream. Yang ditambahkan ZRouter di atasnya adalah lapisan sharing dan manajemen yang tidak dimiliki upstream:

| Fitur | 9Router v0.5.131 | ZRouter 1.0.0 |
|---|---|---|
| Routing inti, RTK, combo, provider | ✅ | ✅ warisan upstream |
| Berbagi API key (link handoff) | ❌ | ✅ link berbagi + penerima terpantau |
| Pool key bersama + kuota token pool | ❌ | ✅ satu key untuk semua penerima, max token bisa diedit, bisa reset |
| Batas per-key (jam/hari/RPM/concurrency/masa berlaku) | ❌ | ✅ ditegakkan saat request masuk |
| Key pribadi yang tidak bisa dibagikan | ❌ | ✅ tanpa tombol berbagi, pembuatan link diblokir |
| Injeksi system prompt (global / per-model / per-key + alias) | ❌ | ✅ urutan gabung berlapis, aturan khusus alias |
| Market manual (paket & key pembeli khusus pemilik) | ❌ | ✅ paket, kuota, jeda/cabut, ringkasan penjualan |
| Domain Berbagi (domain router atau domain terpisah) | ❌ | ✅ dua mode eksplisit, dashboard tersembunyi di host berbagi |
| Provider SubQ & Nous bawaan | ❌ | ✅ Savant ctx 4M, katalog Nous |
| Context length asli per model | ⚠️ estimasi generik | ✅ angka otoritatif, tanpa karangan |
| Usage provider yang lapor 0/0 | ❌ request hilang | ✅ diestimasi termasuk argumen tool-call, kuota tetap berkurang |
| Zona waktu pemakaian | waktu lokal server | ✅ batas hari, rollup, log Asia/Jakarta |
| UI | tema upstream | glassmorphism, background anime, logo/background mengikuti aksen, gelap terkunci |
| Bahasa | Inggris duluan | UI Bahasa Indonesia penuh (i18n tetap ada) |
| Branding / CLI | 9Router | ZRouter di mana-mana, termasuk CLI; konfigurasi lama tetap terbaca |
| Kredensial OAuth Google | tertanam di source | dibaca dari environment variable |

Singkatnya: 9Router itu router-nya; ZRouter adalah router yang sama plus berbagi key dengan kuota pool, governance per-key, kendali prompt, dan meja jualan manual — dibuat untuk menjalankan satu gateway buat diri sendiri dan orang-orang yang lu bagi aksesnya.

---

## 🚀 Mulai cepat

Butuh **Node.js ≥ 20.18.1**.

```bash
git clone https://github.com/rndsa/zrouter.git
cd zrouter
npm install
npm run build
npm start
```

Lalu buka dashboard (port default **20127** untuk `npm start`; Docker memakai **20128**), atur password admin saat pertama jalan, tambahkan provider, dan arahkan tool AI lu ke:

```
http://localhost:20127/v1
```

dengan API key yang lu buat di dashboard.

### Docker

```bash
docker compose up -d
```

File compose memetakan port `20128` dan menyimpan data di volume. Lihat [DOCKER.md](../DOCKER.md).

### Environment

Salin `.env.example` dan sesuaikan. Yang paling penting:

| Variable | Kegunaan |
|---|---|
| `DATA_DIR` | Tempat database SQLite dan data runtime (default `~/.zrouter`) |
| `PORT` | Port listen |
| `INITIAL_PASSWORD` | Password admin pertama (kalau tidak, atur di dashboard saat pertama jalan) |
| `JWT_SECRET` / `API_KEY_SECRET` | Secret penandatangan sesi dan API-key — atur sendiri di production |
| `OBSERVABILITY_ENABLED` | Log detail request; atur `false` agar isi prompt tidak pernah disimpan |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Opsional — mengaktifkan login OAuth Gemini / Gemini CLI |
| `ANTIGRAVITY_OAUTH_CLIENT_ID` / `ANTIGRAVITY_OAUTH_CLIENT_SECRET` | Opsional — mengaktifkan login OAuth Antigravity |

> **Kredensial OAuth dari environment.** Berbeda dengan upstream, ZRouter tidak membawa Client ID/secret OAuth Google yang tertanam. Tanpa variable di atas, provider OAuth Gemini dan Antigravity cukup melaporkan "belum dikonfigurasi" alih-alih crash; provider lain tetap jalan seperti biasa.

---

## 🔄 Cara kerjanya

```
┌─────────────┐      ┌──────────────────────────────┐      ┌──────────────┐
│  Tool AI    │ ───▶ │            ZRouter           │ ───▶ │  Provider    │
│ Claude Code │      │  routing · RTK · combo       │      │ 40+ upstream │
│ Codex, ...  │ ◀─── │  sharing · kuota · prompt    │ ◀─── │  + SubQ/Nous │
└─────────────┘      └──────────────────────────────┘      └──────────────┘
                              ▲
                     penerima klaim link
                     berbagi → satu pool key
```

1. Tambahkan provider dan buat combo di dashboard.
2. Buat API key buat diri sendiri — tandai yang pribadi sebagai **pribadi**.
3. Buat orang lain, buat link berbagi dengan allowlist model dan kuota token pool; mereka klaim dan dapat pool key bersama.
4. Pantau pemakaian, kuota, dan penerima di **Pemakaian** dan **API Berbagi**.

---

## 📄 Lisensi

MIT — lihat [LICENSE](../LICENSE). ZRouter berdasarkan [9Router](https://github.com/decolua/9router) karya decolua dan kontributor; pemberitahuan hak cipta upstream dipertahankan.
