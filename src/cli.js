import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { toHex } from "viem";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { checkWalletStatus } from "./checker.js";
import { getPoints } from "./api.js";
import { ZayroBot } from "./zayroBot.js";
import { getSavedSessionKey } from "./sessionStore.js";
import { c, printBanner, shortAddr } from "./logger.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function entryToPrivateKey(entry) {
  const trimmed = entry.trim();
  if (trimmed.includes(" ")) {
    const acc = mnemonicToAccount(trimmed);
    return toHex(acc.getHdKey().privateKey);
  }
  return trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
}

function getRawEntriesFromEnv() {
  const fromEnv = (process.env.PRIVATE_KEYS || "")
    .split(/[,\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromEnv.length) return fromEnv;

  const keysFile = path.resolve(process.cwd(), "keys.txt");
  if (fs.existsSync(keysFile)) {
    return fs
      .readFileSync(keysFile, "utf8")
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("#"));
  }
  return [];
}

function resolveKeyEntries() {
  return getRawEntriesFromEnv().map((entry, idx) => {
    try {
      const pk = entryToPrivateKey(entry);
      const account = privateKeyToAccount(pk);
      return { ok: true, pk, address: account.address, index: idx };
    } catch (err) {
      return { ok: false, error: err.message || "Invalid key/mnemonic", index: idx };
    }
  });
}

function printStatusCard(s, index, total) {
  const giwaCol =
    s.giwaEth === null
      ? `${c.bRed}RPC Err${c.reset}`
      : s.giwaEth >= 0.001
      ? `${c.bGreen}${s.giwaEth.toFixed(6)} ETH${c.reset}`
      : `${c.bYellow}${s.giwaEth.toFixed(6)} ETH${c.reset}`;
  const sepCol =
    s.sepoliaEth === null
      ? `${c.bRed}RPC Err${c.reset}`
      : `${c.cyan}${s.sepoliaEth.toFixed(5)} ETH${c.reset}`;
  const sessBadge = s.sessionValid ? c.tagOk("1-CLICK ON") : c.tagWarn("1-CLICK OFF");
  const tradeBadge = s.tradingPaused ? c.tagWarn("TRADE PAUSED") : c.tagOk("TRADE OPEN");
  const errBadge = s.rpcError ? ` ${c.tagErr("RPC ERR")}` : s.apiError ? ` ${c.tagErr("API ERR")}` : "";

  console.log(
    `\n${c.bBlue}┌─[${c.bWhite}${c.bold} #${String(index + 1).padStart(2, "0")}/${String(total).padStart(2, "0")} ${c.bCyan}${s.address}${c.bBlue} ]${c.reset} ${sessBadge} ${tradeBadge}${errBadge}`
  );
  console.log(
    `${c.bBlue}│${c.reset} ${c.dim}GIWA ETH:${c.reset} ${giwaCol}  ${c.dim}│${c.reset}  ${c.dim}Sepolia:${c.reset} ${sepCol}  ${c.dim}│${c.reset}  ${c.dim}Points:${c.reset} ${c.bYellow}${s.points}${c.reset}`
  );
  console.log(
    `${c.bBlue}│${c.reset} ${c.dim}USDC:${c.reset} ${c.green}${s.walletUsdc.toFixed(2)}${c.reset} wallet / ${c.bGreen}${s.exchangeUsdc.toFixed(2)}${c.reset} exchange  ${c.dim}│${c.reset}  ${c.dim}ZAYRO:${c.reset} ${c.bMagenta}${s.zayroToken.toFixed(2)}${c.reset} (${c.magenta}${s.stakedZayro.toFixed(2)} staked${c.reset})`
  );
  if (s.giwaEth !== null && s.giwaEth < 0.001) {
    console.log(`${c.bBlue}│${c.reset} ${c.bYellow}⚠ ${s.fundingAdvice}${c.reset}`);
  }
  console.log(`${c.bBlue}└──────────────────────────────────────────────────────────────${c.reset}`);
}

function printSummaryTable(rows) {
  console.log(`\n${c.bCyan}${c.bold}═══════════════════════════ RINGKASAN HASIL ═══════════════════════════${c.reset}`);
  console.log(
    `${c.dim}#   Address        GIWA ETH    USDC (W / E)      Points   Status${c.reset}`
  );
  console.log(`${c.dim}───────────────────────────────────────────────────────────────────────${c.reset}`);
  for (const r of rows) {
    const idx = String(r.index).padEnd(3);
    const addr = (r.address ? shortAddr(r.address) : "InvalidKey").padEnd(14);
    const eth = (r.giwaEth !== null ? r.giwaEth.toFixed(5) : "RPC_ERR").padEnd(11);
    const usdc = `${r.walletUsdc.toFixed(2)} / ${r.exchangeUsdc.toFixed(2)}`.padEnd(17);
    const pts = String(r.points).padEnd(8);
    let st = `${c.bGreen}OK${c.reset}`;
    if (r.error) st = `${c.bRed}ERR: ${r.error.slice(0, 24)}${c.reset}`;
    else if (r.rpcError) st = `${c.bYellow}RPC_ERR${c.reset}`;
    else if (r.apiError) st = `${c.bYellow}API_ERR${c.reset}`;
    console.log(`${c.white}${idx}${c.reset} ${c.bCyan}${addr}${c.reset} ${c.yellow}${eth}${c.reset} ${c.green}${usdc}${c.reset} ${c.bYellow}${pts}${c.reset} ${st}`);
  }
  console.log(`${c.bCyan}${c.bold}═══════════════════════════════════════════════════════════════════════${c.reset}\n`);
}

async function runAutoForKey(pk, referralCode, index, total) {
  const bot = new ZayroBot(pk, { giwaRpc: process.env.GIWA_RPC });
  const savedSess = getSavedSessionKey(bot.address);
  const sessAddr = savedSess ? privateKeyToAccount(savedSess).address : null;

  const status = await checkWalletStatus(bot.address, sessAddr, {
    giwaRpc: process.env.GIWA_RPC,
    sepoliaRpc: process.env.ETH_SEPOLIA_RPC,
  });
  printStatusCard(status, index, total);

  if (status.giwaEth === null || status.giwaEth < 0.0001) {
    bot.log("warn", "Dilewati: saldo GIWA Sepolia ETH tidak cukup atau RPC gagal.");
    return {
      bot,
      summary: {
        index: index + 1,
        ...status,
        error: status.giwaEth === null ? "GIWA RPC error" : "Low GIWA ETH",
      },
    };
  }

  // 1. One-click trading session
  await bot.ensureOneClickSession();

  // 2. Bind referral & set username
  if (referralCode) {
    await bot.bindReferral(referralCode).catch((e) => bot.log("warn", `Referral: ${e.message}`));
  }
  await bot.ensureUsername().catch((e) => bot.log("warn", `Username: ${e.message}`));

  // 3. Swap ETH -> USDC ONLY if AUTO_SWAP=true AND wallet/exchange USDC < 10 AND no swap used today
  const autoSwap = (process.env.AUTO_SWAP || "false").toLowerCase() === "true";
  const swapEthAmt = process.env.SWAP_ETH_AMOUNT || "0.001";
  const alreadySwappedToday =
    status.swapLeftUsdc !== null && status.swapLeftUsdc < status.swapDailyUsdc;
  if (!autoSwap) {
    if (status.walletUsdc < 10 && status.exchangeUsdc < 10) {
      bot.log("warn", "Auto-swap dimatikan (AUTO_SWAP=false) agar GIWA ETH awet.");
    }
  } else if (alreadySwappedToday && status.walletUsdc < 10 && status.exchangeUsdc < 10) {
    bot.log("warn", `Swap hari ini sudah tercatat (sisa kuota ${status.swapLeftUsdc} USDC) — tunggu kredit masuk.`);
  } else if (status.walletUsdc < 10 && status.exchangeUsdc < 10 && status.swapOpen) {
    if (status.swapLeftUsdc === null) {
      bot.log("warn", "Gagal cek kuota swap harian; skip auto-swap demi keamanan.");
    } else if (status.swapLeftUsdc < 10) {
      bot.log("warn", `Kuota swap harian tersisa ${status.swapLeftUsdc} USDC (< 10).`);
    } else if (status.giwaEth >= Number(swapEthAmt) + 0.0003) {
      await bot.swapEthToUsdc(swapEthAmt).catch((e) => bot.log("err", `Swap: ${e.message}`));
    } else {
      bot.log("warn", `GIWA ETH (${status.giwaEth.toFixed(6)}) < min swap ${swapEthAmt} + gas.`);
    }
  }

  // 4. Deposit wallet USDC to exchange if needed
  const refreshed = await checkWalletStatus(bot.address, bot.sessionAccount?.address, {
    giwaRpc: process.env.GIWA_RPC,
    sepoliaRpc: process.env.ETH_SEPOLIA_RPC,
  });
  const depositAmt = Number(process.env.DEPOSIT_USDC_AMOUNT || "10");
  if (!refreshed.rpcError && refreshed.walletUsdc >= depositAmt && refreshed.exchangeUsdc < depositAmt) {
    await bot.depositUsdc(depositAmt).catch((e) => bot.log("err", `Deposit: ${e.message}`));
  }

  // 5. Trade (open & close) if exchange has margin and trading is open
  const market = process.env.TRADE_MARKET || "BTC";
  const isLong = (process.env.TRADE_SIDE || "long").toLowerCase() !== "short";
  const leverage = Number(process.env.TRADE_LEVERAGE || "10");
  const marginUsdc = Number(process.env.TRADE_MARGIN_USDC || "10");
  const holdSec = Number(process.env.TRADE_HOLD_SECONDS || "15");

  const preTrade = await checkWalletStatus(bot.address, bot.sessionAccount?.address, {
    giwaRpc: process.env.GIWA_RPC,
    sepoliaRpc: process.env.ETH_SEPOLIA_RPC,
  });

  if (preTrade.tradingPaused) {
    bot.log("warn", "Trade dilewati (server Zayro sedang tradingPaused: true).");
  } else if (!preTrade.rpcError && preTrade.exchangeUsdc >= marginUsdc) {
    const opened = await bot
      .openTrade({ market, isLong, leverage, marginUsdc })
      .catch((e) => {
        bot.log("err", `Open: ${e.message}`);
        return null;
      });
    if (opened) {
      await sleep(holdSec * 1000);
      const positions = await bot.getOpenPositions();
      for (const pos of positions) {
        await bot.closeTrade(pos.id).catch((e) => bot.log("err", `Close #${pos.id}: ${e.message}`));
      }
    }
  } else if (!preTrade.rpcError) {
    bot.log("warn", `Exchange USDC (${preTrade.exchangeUsdc.toFixed(2)}) < margin ${marginUsdc}.`);
  }

  // 6. Stake ZAYRO & claim USDC rewards
  await bot.stakeAllZayro().catch((e) => bot.log("err", `Stake: ${e.shortMessage || e.message}`));
  await bot.claimStakingRewards().catch((e) => bot.log("err", `Claim rewards: ${e.shortMessage || e.message}`));

  // 7. Complete daily/eligible missions (reads fresh on-chain staked balance)
  await bot.completeMissions(null).catch((e) => bot.log("err", `Missions: ${e.message}`));

  // 8. Auto roulette spin if AUTO_SPIN=true, points >= 500, and >= 1 settled trade
  const autoSpin = (process.env.AUTO_SPIN || "true").toLowerCase() === "true";
  const postMissionState = await checkWalletStatus(bot.address, bot.sessionAccount?.address, {
    giwaRpc: process.env.GIWA_RPC,
    sepoliaRpc: process.env.ETH_SEPOLIA_RPC,
  });
  if (autoSpin && postMissionState.points >= 500) {
    const ptsInfo = await getPoints(bot.address);
    const trades = typeof ptsInfo?.trades === "number" ? ptsInfo.trades : 0;
    if (trades > 0) {
      let avail = postMissionState.points;
      for (let s = 0; s < 5 && avail >= 500; s++) {
        const draw = await bot.spinCase().catch((e) => {
          bot.log("err", `Spin: ${e.message}`);
          return null;
        });
        if (!draw) break;
        avail -= 500;
      }
    } else {
      bot.log("warn", `Roulette dilewati (butuh >= 1 trade selesai; points: ${postMissionState.points}).`);
    }
  }

  const finalState = await checkWalletStatus(bot.address, bot.sessionAccount?.address, {
    giwaRpc: process.env.GIWA_RPC,
    sepoliaRpc: process.env.ETH_SEPOLIA_RPC,
  });
  return { bot, summary: { index: index + 1, ...finalState, error: null } };
}

async function main() {
  printBanner();
  const [cmd = "auto", arg1] = process.argv.slice(2);

  if (cmd === "check") {
    const targets =
      arg1 && arg1.startsWith("0x") && arg1.length === 42
        ? [{ ok: true, address: arg1 }]
        : resolveKeyEntries();

    if (!targets.length) {
      console.error(`${c.bRed}Usage:${c.reset} node src/cli.js check <0xAddress>  atau isi keys.txt / .env`);
      process.exit(1);
    }
    for (let i = 0; i < targets.length; i++) {
      const item = targets[i];
      if (!item.ok) {
        console.log(`  ${c.bRed}[ERR]${c.reset} Entry #${i + 1}: ${item.error}`);
        continue;
      }
      try {
        const saved = getSavedSessionKey(item.address);
        const sessAddr = saved ? privateKeyToAccount(saved).address : null;
        const st = await checkWalletStatus(item.address, sessAddr, {
          giwaRpc: process.env.GIWA_RPC,
          sepoliaRpc: process.env.ETH_SEPOLIA_RPC,
        });
        printStatusCard(st, i, targets.length);
      } catch (err) {
        console.log(`  ${c.bRed}[ERR]${c.reset} Wallet #${i + 1} (${item.address}): ${err.message}`);
      }
    }
    return;
  }

  const entries = resolveKeyEntries();

  if (cmd === "auto") {
    if (!entries.length) {
      console.error(`${c.bRed}Error:${c.reset} Isi PRIVATE_KEYS di .env atau buat keys.txt terlebih dahulu.`);
      process.exit(1);
    }
    const baseRef = (process.env.REFERRAL_CODE || "").trim();
    let wallet1Ref = null;
    const summaries = [];

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry.ok) {
        console.log(`  ${c.bRed}[ERR]${c.reset} Wallet #${i + 1}: ${entry.error}`);
        summaries.push({
          index: i + 1,
          address: null,
          giwaEth: null,
          walletUsdc: 0,
          exchangeUsdc: 0,
          points: 0,
          error: entry.error,
        });
        continue;
      }

      const refToUse = i === 0 ? baseRef : wallet1Ref || baseRef;
      try {
        const { bot, summary } = await runAutoForKey(entry.pk, refToUse, i, entries.length);
        summaries.push(summary);
        if (i === 0 && bot) {
          wallet1Ref = await bot.getMyReferralCode().catch(() => null);
        }
      } catch (err) {
        console.log(`  ${c.bRed}[ERR]${c.reset} Wallet #${i + 1} (${shortAddr(entry.address)}): ${err.shortMessage || err.message}`);
        summaries.push({
          index: i + 1,
          address: entry.address,
          giwaEth: null,
          walletUsdc: 0,
          exchangeUsdc: 0,
          points: 0,
          error: err.shortMessage || err.message,
        });
      }
      if (i < entries.length - 1) await sleep(1000);
    }
    printSummaryTable(summaries);
    return;
  }

  if (["session", "swap", "deposit", "trade", "stake", "missions", "spin"].includes(cmd)) {
    if (!entries.length) {
      console.error(`${c.bRed}Error:${c.reset} Isi PRIVATE_KEYS di .env atau buat keys.txt terlebih dahulu.`);
      process.exit(1);
    }
    for (const entry of entries) {
      if (!entry.ok) {
        console.log(`  ${c.bRed}[ERR]${c.reset} Entry #${entry.index + 1}: ${entry.error}`);
        continue;
      }
      try {
        const bot = new ZayroBot(entry.pk, { giwaRpc: process.env.GIWA_RPC });
        if (cmd === "session") await bot.ensureOneClickSession();
        if (cmd === "swap") await bot.swapEthToUsdc(arg1 || process.env.SWAP_ETH_AMOUNT || "0.001");
        if (cmd === "deposit") await bot.depositUsdc(Number(arg1 || process.env.DEPOSIT_USDC_AMOUNT || "10"));
        if (cmd === "trade") {
          await bot.openTrade({
            market: process.env.TRADE_MARKET || "BTC",
            isLong: (process.env.TRADE_SIDE || "long").toLowerCase() !== "short",
            leverage: Number(process.env.TRADE_LEVERAGE || "10"),
            marginUsdc: Number(arg1 || process.env.TRADE_MARGIN_USDC || "10"),
          });
        }
        if (cmd === "stake") {
          await bot.stakeAllZayro();
          await bot.claimStakingRewards();
        }
        if (cmd === "missions") await bot.completeMissions(null);
        if (cmd === "spin") await bot.spinCase();
      } catch (err) {
        console.log(`  ${c.bRed}[ERR]${c.reset} ${err.message}`);
      }
    }
    return;
  }

  console.log(`
${c.bWhite}${c.bold}Commands:${c.reset}
  ${c.bCyan}npm start${c.reset}                     Jalankan full auto pipeline (default)
  ${c.bCyan}npm run check${c.reset} [0xAddress]     Cek saldo GIWA, Sepolia, USDC, ZAYRO & points
  ${c.bCyan}node src/cli.js session${c.reset}       Aktifkan one-click trading session key
  ${c.bCyan}node src/cli.js swap${c.reset} [eth]    Swap GIWA ETH -> USDC (default 0.001 ETH)
  ${c.bCyan}node src/cli.js deposit${c.reset} [usd] Deposit USDC ke Exchange (min 10)
  ${c.bCyan}node src/cli.js trade${c.reset} [usd]   Buka posisi trade
  ${c.bCyan}node src/cli.js stake${c.reset}         Stake ZAYRO & claim USDC rewards
  ${c.bCyan}node src/cli.js missions${c.reset}      Klaim daily/on-chain missions
  ${c.bCyan}node src/cli.js spin${c.reset}          Putar roulette (500 pts/spin)
`);
}

main().catch((err) => {
  console.error(`${c.bRed}Fatal:${c.reset} ${err.message || err}`);
  process.exit(1);
});
