# Zayro Trade Testnet Automation (GIWA Sepolia)

Automated CLI system for [Zayro Trade](https://zayro.trade/) on **GIWA Sepolia Testnet** (`Chain ID: 91342`).

## Features
- **Balance & Bridge Checker (`check`)**: Checks GIWA Sepolia ETH, Ethereum Sepolia ETH (tells you if you need to bridge via `https://sepolia-bridge.giwa.io/` or use `https://faucet.lambda256.io/giwa-sepolia`), Wallet USDC, Exchange USDC, ZAYRO token, Staked ZAYRO, Points, and Missions.
- **One-Click Trading (`session`)**: Generates & registers an ephemeral session key via EIP-712 `RegisterSessionKey` on `Zayro SessionKeyManager`.
- **Referral Bind**: Binds `REFERRAL_CODE` (if set in `.env`) on Wallet #1, then automatically chains Wallet #1's referral code to Wallets #2+.
- **ETH → USDC Swap (`swap`)**: Swaps GIWA ETH for Test USDC via Zayro's relayer swap endpoint (disabled in `auto` by default via `AUTO_SWAP=false` to preserve gas).
- **Deposit & Trade (`deposit`, `trade`)**: Approves & deposits USDC into Exchange, then signs `OpenIntent` / `CloseIntent` EIP-712 orders with the session key.
- **Stake ZAYRO (`stake`)**: Approves & stakes ZAYRO tokens to earn USDC rewards, and claims accrued rewards.
- **Points & Missions (`missions`)**: Sets profile username and claims eligible daily/on-chain missions (`checkin`, `follow`, `referred`, `username`, `staked`, `first-trade`, `invite`).
- **Roulette Spin (`spin`)**: Spins Zayro roulette (`500` points/spin, requires 1 settled trade).

## Setup
```bash
npm install
cp .env.example .env
# Add PRIVATE_KEYS in .env OR create keys.txt (1 private key or mnemonic per line)
npm run check
npm start
```
