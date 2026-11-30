# Zayro Trade Testnet Bot (GIWA Sepolia)

Automasi CLI harian untuk **Zayro Trade** ([https://zayro.trade](https://zayro.trade)) di jaringan **GIWA Sepolia Testnet** (`Chain ID: 91342`) menggunakan Node.js dan `viem`.

> [!WARNING]
> **DISCLAIMER:**
> Proyek ini dibuat semata-mata untuk **tujuan edukasi dan pembelajaran** mengenai interaksi smart contract EVM, EIP-712 session key, dan otomasi testnet berbasis Node.js. Segala risiko atau konsekuensi dari penggunaan script ini menjadi tanggung jawab pengguna masing-masing.

## Tujuan Proyek (Edukasi)

Repository ini disusun sebagai bahan belajar praktis mengenai:
- **Interaksi EVM & `viem`**: Membaca state kontrak (`balanceOf`, `balances`, `staked`, `earned`) dan mengirim transaksi (`approve`, `deposit`, `stake`, `claim`).
- **EIP-712 Typed Data & Session Key**: Mekanisme delegasi tanda tangan *one-click trading* (`RegisterSessionKey`, `OpenIntent`, `CloseIntent`) tanpa mengekspos kunci utama di setiap order.
- **Resilience & Security Hygiene**: Penanganan *timeout*, *retry/backoff*, validasi *receipt*, write atomik pada store lokal, dan pemisahan kredensial via `.gitignore`.

---

## Fitur Utama

- **Cek Saldo & Bridge Checker (`check`)**: Mengecek saldo **GIWA Sepolia ETH**, **Ethereum Sepolia ETH** (memberi saran apakah perlu bridge via `https://sepolia-bridge.giwa.io/` atau klaim faucet `https://faucet.lambda256.io/giwa-sepolia`), USDC wallet/exchange, token ZAYRO, staked ZAYRO, points, dan status misi.
- **Multi-Wallet Otomatis**: Mendukung banyak akun sekaligus (private key `0x...` maupun mnemonic 12/24 kata) melalui `keys.txt` atau `PRIVATE_KEYS` di `.env`.
- **One-Click Trading (`session`)**: Generate dan registrasi session key EIP-712 (`RegisterSessionKey`) pada kontrak `Zayro SessionKeyManager`, lalu menyimpannya lokal di `.zayro-sessions.json`.
- **Auto Referral Chain**: Wallet #1 mengikat `REFERRAL_CODE` (jika diisi di `.env`), lalu Wallet #2+ otomatis berantai menggunakan kode referral milik Wallet #1.
- **Swap ETH → USDC (`swap`)**: Menukar GIWA ETH menjadi Test USDC lewat relayer swap Zayro (di `npm start` default `AUTO_SWAP=false` agar GIWA ETH awet untuk gas).
- **Deposit, Trade, Stake & Missions**: Otomatis approve & deposit USDC, buka/tutup posisi perp (`OpenIntent`/`CloseIntent`), stake ZAYRO & klaim reward USDC, serta klaim misi eligible (`checkin`, `follow`, `referred`, `username`, `staked`, `first-trade`, `invite`).
- **Roulette Spin (`spin`)**: Otomatis memutar roulette Zayro di `npm start` (`AUTO_SPIN=true`, `500` points/spin, saat minimal 1 trade selesai) atau manual lewat `node src/cli.js spin`.
- **Tampilan Terminal Presisi**: Dilengkapi card status berwarna ANSI, badge status, dan tabel ringkasan akhir yang rapi.
- **Aman**: `keys.txt`, `.env`, `.zayro-sessions.json`, dan `.zayro-swaps.json` otomatis diabaikan oleh `.gitignore`.

---

## Panduan Instalasi & Penggunaan

### 1. Prasyarat
- Pastikan **Node.js** (v18+ / v20+ / v24+) sudah terinstal (`node -v`).

### 2. Instalasi & Konfigurasi
1. Install dependensi:
   ```bash
   npm install
   ```
2. Salin template konfigurasi:
   ```bash
   cp .env.example .env
   cp keys.txt.example keys.txt
   ```
3. Isi `keys.txt` dengan **1 private key (`0x...`) atau mnemonic per baris**:
   ```text
   # keys.txt
   0x0000000000000000000000000000000000000000000000000000000000000001
   word1 word2 word3 ... word12
   ```
   *(Opsional)* Atur `REFERRAL_CODE`, `AUTO_SWAP`, atau parameter trade di `.env`.

### 3. Menjalankan Bot
```bash
# Jalankan full pipeline harian (default: auto)
npm start

# Cek saldo GIWA ETH, Sepolia ETH, USDC, ZAYRO & points
npm run check

# Perintah satuan (opsional)
node src/cli.js session          # Aktifkan one-click trading
node src/cli.js swap 0.001       # Swap GIWA ETH -> USDC manual
node src/cli.js deposit 10       # Deposit USDC ke Exchange
node src/cli.js trade 10         # Buka posisi trade
node src/cli.js stake            # Stake ZAYRO & claim USDC rewards
node src/cli.js missions         # Klaim misi eligible
node src/cli.js spin             # Putar roulette (500 pts/spin)
```
