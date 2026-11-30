import crypto from "node:crypto";
import {
  createPublicClient,
  createWalletClient,
  formatUnits,
  http,
  isAddress,
  maxUint256,
  parseEther,
  parseUnits,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  CONTRACTS,
  EIP712_TYPES,
  ERC20_ABI,
  EXCHANGE_ABI,
  GIWA_CHAIN_ID,
  GIWA_RPC_DEFAULT,
  INSTRUMENTS,
  MIN_DEPOSIT_USDC,
  SESSION_DAYS,
  SESSION_KEYS_ABI,
  STAKING_ABI,
  USDC_DECIMALS,
  ZAYRO_DECIMALS,
  ZERO_ADDRESS,
  makeGiwaChain,
} from "./config.js";
import {
  bindReferralApi,
  claimMissionApi,
  closePositionApi,
  getAccount,
  getHealth,
  getMissions,
  getNamesApi,
  getPoints,
  getReferralCodeApi,
  getSwapLimit,
  openPositionApi,
  registerSession,
  setNameApi,
  spinCaseApi,
  submitSwapHash,
} from "./api.js";
import {
  clearPendingSwap,
  getPendingSwap,
  getSavedSessionKey,
  savePendingSwap,
  saveSessionKey,
} from "./sessionStore.js";
import { c, shortAddr } from "./logger.js";

function randomUint256() {
  return BigInt("0x" + crypto.randomBytes(32).toString("hex"));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ZayroBot {
  constructor(privateKey, opts = {}) {
    const pk = privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) {
      throw new Error("Invalid private key format (expected 32-byte hex)");
    }
    this.account = privateKeyToAccount(pk);
    this.address = this.account.address;
    this.rpcUrl = opts.giwaRpc || GIWA_RPC_DEFAULT;
    this.chain = makeGiwaChain(this.rpcUrl);

    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: http(this.rpcUrl, { timeout: 15000, retryCount: 3, retryDelay: 1500 }),
    });
    this.walletClient = createWalletClient({
      account: this.account,
      chain: this.chain,
      transport: http(this.rpcUrl, { timeout: 15000, retryCount: 3, retryDelay: 1500 }),
    });

    const savedSessionPk = getSavedSessionKey(this.address);
    this.sessionAccount = savedSessionPk ? privateKeyToAccount(savedSessionPk) : null;
  }

  log(level, msg) {
    const tag =
      level === "ok"
        ? `${c.bGreen}[OK]${c.reset}`
        : level === "warn"
        ? `${c.bYellow}[SKIP]${c.reset}`
        : level === "err"
        ? `${c.bRed}[ERR]${c.reset}`
        : `${c.bCyan}[INFO]${c.reset}`;
    console.log(`  ${c.dim}${shortAddr(this.address)}${c.reset} ${tag} ${msg}`);
  }

  async waitReceipt(hash, label = "Transaction") {
    const receipt = await this.publicClient.waitForTransactionReceipt({
      hash,
      timeout: 60000,
    });
    if (receipt.status !== "success") {
      throw new Error(`${label} reverted on-chain (${hash})`);
    }
    return receipt;
  }

  async ensureOneClickSession() {
    if (this.sessionAccount) {
      const valid = await this.publicClient.readContract({
        address: CONTRACTS.sessionKeys,
        abi: SESSION_KEYS_ABI,
        functionName: "isValidSessionKey",
        args: [this.address, this.sessionAccount.address],
      });
      if (valid) {
        return this.sessionAccount;
      }
    }

    const sessionPk = generatePrivateKey();
    const sessionAcc = privateKeyToAccount(sessionPk);
    const expiry = BigInt(Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400);
    const nonce = await this.publicClient.readContract({
      address: CONTRACTS.sessionKeys,
      abi: SESSION_KEYS_ABI,
      functionName: "nonces",
      args: [this.address],
    });

    const signature = await this.walletClient.signTypedData({
      account: this.account,
      domain: {
        name: "Zayro SessionKeyManager",
        version: "2",
        chainId: GIWA_CHAIN_ID,
        verifyingContract: CONTRACTS.sessionKeys,
      },
      types: EIP712_TYPES,
      primaryType: "RegisterSessionKey",
      message: {
        user: this.address,
        sessionKey: sessionAcc.address,
        feeAddress: ZERO_ADDRESS,
        expiry,
        nonce,
      },
    });

    this.log("info", "Mendaftarkan One-Click session key...");
    let res;
    for (let attempt = 1; attempt <= 3; attempt++) {
      res = await registerSession({
        user: this.address,
        sessionKey: sessionAcc.address,
        feeAddress: ZERO_ADDRESS,
        expiry: expiry.toString(),
        signature,
      });
      if (res.ok) break;

      const alreadyValid = await this.publicClient
        .readContract({
          address: CONTRACTS.sessionKeys,
          abi: SESSION_KEYS_ABI,
          functionName: "isValidSessionKey",
          args: [this.address, sessionAcc.address],
        })
        .catch(() => false);
      if (alreadyValid) {
        res = { ok: true };
        break;
      }

      const msg = String(res.reason || "");
      if (attempt < 3 && (res.transient || /busy|timeout|aborted|network|fetch/i.test(msg))) {
        this.log("warn", `Relayer sibuk (percobaan ${attempt}/3), tunggu 5s...`);
        await sleep(5000);
        continue;
      }
      break;
    }

    if (!res.ok) {
      throw new Error(`Session registration failed: ${res.reason || JSON.stringify(res)}`);
    }

    let confirmed = false;
    for (let i = 0; i < 10; i++) {
      const valid = await this.publicClient
        .readContract({
          address: CONTRACTS.sessionKeys,
          abi: SESSION_KEYS_ABI,
          functionName: "isValidSessionKey",
          args: [this.address, sessionAcc.address],
        })
        .catch(() => false);
      if (valid) {
        confirmed = true;
        break;
      }
      await sleep(3000);
    }

    if (!confirmed) {
      throw new Error("Session key registered by relayer, but not yet confirmed on-chain after 30s");
    }

    saveSessionKey(this.address, sessionPk);
    this.sessionAccount = sessionAcc;
    this.log("ok", `One-Click aktif ${c.dim}(${shortAddr(sessionAcc.address)})${c.reset}`);
    return sessionAcc;
  }

  async sessionSign(message) {
    const sess = await this.ensureOneClickSession();
    const signature = await sess.signMessage({ message });
    return { sessionKey: sess.address, signature };
  }

  async getMyReferralCode() {
    const auth = await this.sessionSign(
      `zayro code: ${this.address.toLowerCase()}`
    );
    const res = await getReferralCodeApi({
      user: this.address,
      ...auth,
    });
    if (res.ok && res.code) {
      this.log("info", `Kode referral saya: ${c.bMagenta}${res.code}${c.reset}`);
      return res.code;
    }
    return null;
  }

  async ensureUsername() {
    const namesData = await getNamesApi();
    const existing = namesData?.names?.[this.address.toLowerCase()];
    if (existing) {
      return existing;
    }
    const desired = `trader_${this.address.slice(2, 8).toLowerCase()}`;
    const at = Date.now();
    const auth = await this.sessionSign(
      `zayro name: ${this.address.toLowerCase()} ${desired} at ${at}`
    );
    const res = await setNameApi({
      user: this.address,
      ...auth,
      name: desired,
      at,
    });
    if (res.ok) {
      this.log("ok", `Username diset: ${c.bCyan}${res.name || desired}${c.reset}`);
      return res.name || desired;
    }
    this.log("warn", `Set username: ${res.reason || "skipped"}`);
    return null;
  }

  async spinCase() {
    const at = Date.now();
    const auth = await this.sessionSign(
      `zayro case: ${this.address.toLowerCase()} at ${at}`
    );
    const res = await spinCaseApi({
      user: this.address,
      ...auth,
      at,
    });
    if (res.ok && res.draw) {
      const prize = res.draw.name || res.draw.prize || res.draw.kind || JSON.stringify(res.draw);
      this.log("ok", `Roulette spin: ${c.bMagenta}${prize}${c.reset}`);
      return res.draw;
    }
    this.log("warn", `Roulette spin: ${res.reason || "tidak memenuhi syarat"}`);
    return null;
  }

  async bindReferral(code) {
    const clean = (code || "").trim().toLowerCase();
    if (!clean) return null;
    const auth = await this.sessionSign(
      `zayro referral: ${this.address.toLowerCase()} joins with code ${clean}`
    );
    const res = await bindReferralApi({
      user: this.address,
      ...auth,
      code: clean,
    });
    if (res.ok) {
      this.log("ok", `Referral bound: ${c.bMagenta}${clean}${c.reset}`);
    } else if (/already/i.test(res.reason || "")) {
      this.log("warn", "Referral sudah terpasang sebelumnya");
    } else {
      this.log("warn", `Referral: ${res.reason || "skipped"}`);
    }
    return res;
  }

  async swapEthToUsdc(ethAmountStr = "0.001") {
    const existingHash = getPendingSwap(this.address);
    if (existingHash) {
      const check = await submitSwapHash(existingHash);
      if (check.ok) {
        clearPendingSwap(this.address);
        const credited = formatUnits(BigInt(check.amount || "0"), USDC_DECIMALS);
        this.log("ok", `Swap sebelumnya sudah masuk: ${c.bGreen}+${credited} USDC${c.reset}`);
        return credited;
      }
      if (check.pending || check.transient) {
        this.log("warn", `Swap sebelumnya (${existingHash.slice(0, 12)}...) masih antre/pending — skip kirim ETH lagi.`);
        return "pending";
      }
      clearPendingSwap(this.address);
    }

    const health = await getHealth();
    if (!health?.swap?.open) {
      throw new Error("ETH->USDC swap is currently closed on Zayro");
    }
    if (!isAddress(health.swap.to) || health.swap.to === ZERO_ADDRESS) {
      throw new Error("Invalid swap recipient address from /health");
    }
    const minWei = BigInt(health.swap.minWei);
    const valueWei = parseEther(String(ethAmountStr));
    if (valueWei < minWei) {
      throw new Error(`Swap amount ${ethAmountStr} ETH < minWei`);
    }

    const limit = await getSwapLimit(this.address);
    if (limit?.left !== undefined && BigInt(limit.left) === 0n) {
      this.log("warn", "Limit swap harian habis (0 USDC left).");
      return null;
    }

    const ethBal = await this.publicClient.getBalance({ address: this.address });
    if (ethBal <= valueWei + parseEther("0.0003")) {
      throw new Error("GIWA ETH tidak cukup untuk swap + gas");
    }

    this.log("info", `Swap ${c.bYellow}${ethAmountStr} ETH${c.reset} -> USDC...`);
    const hash = await this.walletClient.sendTransaction({
      account: this.account,
      chain: this.chain,
      to: health.swap.to,
      value: valueWei,
    });
    savePendingSwap(this.address, hash);
    await this.waitReceipt(hash, "Swap ETH");
    this.log("ok", `Swap tx confirmed ${c.dim}(${hash.slice(0, 12)}...)${c.reset}, cek kredit relayer...`);

    for (let i = 0; i < 3; i++) {
      const res = await submitSwapHash(hash);
      if (res.ok) {
        clearPendingSwap(this.address);
        const credited = formatUnits(BigInt(res.amount || "0"), USDC_DECIMALS);
        this.log("ok", `Swap masuk: ${c.bGreen}+${credited} USDC${c.reset}`);
        return credited;
      }
      if (!res.pending && !res.transient) {
        throw new Error(`Swap refused: ${res.reason || JSON.stringify(res)}`);
      }
      await sleep(5000);
    }
    this.log("warn", "Relayer masih antre mengkredit USDC (tx sudah aman on-chain).");
    return "pending";
  }

  async depositUsdc(amountUsdc) {
    if (!Number.isFinite(amountUsdc) || amountUsdc < MIN_DEPOSIT_USDC) {
      throw new Error(`Invalid deposit amount (min ${MIN_DEPOSIT_USDC} USDC)`);
    }
    const rawAmount = parseUnits(amountUsdc.toFixed(USDC_DECIMALS), USDC_DECIMALS);
    const allowance = await this.publicClient.readContract({
      address: CONTRACTS.usdc,
      abi: ERC20_ABI,
      functionName: "allowance",
      args: [this.address, CONTRACTS.exchange],
    });
    if (allowance < rawAmount) {
      this.log("info", "Approving USDC untuk Exchange...");
      const appHash = await this.walletClient.writeContract({
        address: CONTRACTS.usdc,
        abi: ERC20_ABI,
        functionName: "approve",
        args: [CONTRACTS.exchange, maxUint256],
        account: this.account,
        chain: this.chain,
      });
      await this.waitReceipt(appHash, "Approve USDC");
    }

    this.log("info", `Deposit ${c.bGreen}${amountUsdc} USDC${c.reset} ke Exchange...`);
    const depHash = await this.walletClient.writeContract({
      address: CONTRACTS.exchange,
      abi: EXCHANGE_ABI,
      functionName: "deposit",
      args: [rawAmount],
      account: this.account,
      chain: this.chain,
    });
    await this.waitReceipt(depHash, "Deposit USDC");
    this.log("ok", `Deposit confirmed ${c.dim}(${depHash.slice(0, 12)}...)${c.reset}`);
    return depHash;
  }

  async openTrade({ market = "BTC", isLong = true, leverage = 10, marginUsdc = 10 }) {
    const sess = await this.ensureOneClickSession();
    const instrumentId = INSTRUMENTS[market.toUpperCase()];
    if (instrumentId === undefined) {
      throw new Error(`Unknown market: ${market}`);
    }
    if (!Number.isFinite(marginUsdc) || marginUsdc < MIN_DEPOSIT_USDC) {
      throw new Error(`Invalid trade margin (min ${MIN_DEPOSIT_USDC} USDC)`);
    }
    if (!Number.isInteger(leverage) || leverage < 1 || leverage > 1000) {
      throw new Error(`Invalid leverage: ${leverage} (must be integer 1..1000)`);
    }

    const intent = {
      user: this.address,
      instrumentId,
      isLong,
      fromQueued: false,
      leverage,
      margin: parseUnits(marginUsdc.toFixed(USDC_DECIMALS), USDC_DECIMALS),
      limitPrice: 0n,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
      nonce: randomUint256(),
    };

    const signature = await sess.signTypedData({
      domain: {
        name: "Zayro Orders",
        version: "2",
        chainId: GIWA_CHAIN_ID,
        verifyingContract: CONTRACTS.orders,
      },
      types: EIP712_TYPES,
      primaryType: "OpenIntent",
      message: intent,
    });

    this.log("info", `Open ${market} ${isLong ? c.bGreen + "LONG" : c.bRed + "SHORT"}${c.reset} ${leverage}x (${marginUsdc} USDC)...`);
    const res = await openPositionApi({
      intent: {
        ...intent,
        margin: intent.margin.toString(),
        limitPrice: "0",
        deadline: intent.deadline.toString(),
        nonce: intent.nonce.toString(),
      },
      signature,
    });

    if (!res.ok && !res.pending) {
      throw new Error(`Open trade failed: ${res.reason || JSON.stringify(res)}`);
    }
    this.log("ok", `Open trade: ${res.pending ? "pending fill" : "filled"}`);
    return res;
  }

  async closeTrade(positionId) {
    const sess = await this.ensureOneClickSession();
    const intent = {
      user: this.address,
      positionId: BigInt(positionId),
      limitPrice: 0n,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
      nonce: randomUint256(),
    };

    const signature = await sess.signTypedData({
      domain: {
        name: "Zayro Orders",
        version: "2",
        chainId: GIWA_CHAIN_ID,
        verifyingContract: CONTRACTS.orders,
      },
      types: EIP712_TYPES,
      primaryType: "CloseIntent",
      message: intent,
    });

    this.log("info", `Closing position #${positionId}...`);
    const res = await closePositionApi({
      intent: {
        user: intent.user,
        positionId: positionId.toString(),
        limitPrice: "0",
        deadline: intent.deadline.toString(),
        nonce: intent.nonce.toString(),
      },
      signature,
    });

    if (!res.ok && !res.pending) {
      throw new Error(`Close trade failed: ${res.reason || JSON.stringify(res)}`);
    }
    this.log("ok", `Closed position #${positionId}`);
    return res;
  }

  async stakeAllZayro() {
    const balance = await this.publicClient.readContract({
      address: CONTRACTS.token,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [this.address],
    });
    if (balance === 0n) {
      return null;
    }

    const allowance = await this.publicClient.readContract({
      address: CONTRACTS.token,
      abi: ERC20_ABI,
      functionName: "allowance",
      args: [this.address, CONTRACTS.staking],
    });
    if (allowance < balance) {
      this.log("info", "Approving ZAYRO untuk Staking...");
      const appHash = await this.walletClient.writeContract({
        address: CONTRACTS.token,
        abi: ERC20_ABI,
        functionName: "approve",
        args: [CONTRACTS.staking, maxUint256],
        account: this.account,
        chain: this.chain,
      });
      await this.waitReceipt(appHash, "Approve ZAYRO");
    }

    const humanAmt = formatUnits(balance, ZAYRO_DECIMALS);
    this.log("info", `Staking ${c.bMagenta}${Number(humanAmt).toFixed(4)} ZAYRO${c.reset}...`);
    const stakeHash = await this.walletClient.writeContract({
      address: CONTRACTS.staking,
      abi: STAKING_ABI,
      functionName: "stake",
      args: [balance],
      account: this.account,
      chain: this.chain,
    });
    await this.waitReceipt(stakeHash, "Stake ZAYRO");
    this.log("ok", `Staked ${Number(humanAmt).toFixed(4)} ZAYRO`);
    return stakeHash;
  }

  async claimStakingRewards() {
    const earned = await this.publicClient.readContract({
      address: CONTRACTS.staking,
      abi: STAKING_ABI,
      functionName: "earned",
      args: [this.address],
    });
    if (earned === 0n) {
      return null;
    }
    const amt = formatUnits(earned, USDC_DECIMALS);
    this.log("info", `Claiming ${c.bGreen}${amt} USDC${c.reset} staking rewards...`);
    const hash = await this.walletClient.writeContract({
      address: CONTRACTS.staking,
      abi: STAKING_ABI,
      functionName: "claim",
      account: this.account,
      chain: this.chain,
    });
    await this.waitReceipt(hash, "Claim staking rewards");
    this.log("ok", `Claimed ${amt} USDC rewards`);
    return hash;
  }

  async completeMissions(stakedZayro = null) {
    const data = await getMissions(this.address);
    if (!Array.isArray(data?.missions)) {
      this.log("warn", `Gagal ambil daftar misi: ${data?.reason || "unknown"}`);
      return [];
    }

    let stakedAmt = stakedZayro;
    if (stakedAmt === null) {
      const stakedRaw = await this.publicClient
        .readContract({
          address: CONTRACTS.staking,
          abi: STAKING_ABI,
          functionName: "staked",
          args: [this.address],
        })
        .catch(() => 0n);
      stakedAmt = Number(formatUnits(stakedRaw, ZAYRO_DECIMALS));
    }

    const ptsData = await getPoints(this.address);
    const totalTrades = typeof ptsData?.trades === "number" ? ptsData.trades : 0;

    const results = [];
    for (const m of data.missions) {
      if (m.done || m.locked || m.x || m.claim === "review") continue;
      if (m.id === "staked" && stakedAmt <= 0) continue;
      if (m.id === "first-trade" && totalTrades <= 0) continue;

      const at = Date.now();
      const auth = await this.sessionSign(
        `zayro mission: ${this.address.toLowerCase()} ${m.id} at ${at}`
      );
      const res = await claimMissionApi({
        user: this.address,
        ...auth,
        mission: m.id,
        at,
      });
      if (res.ok) {
        this.log("ok", `Mission ${c.bCyan}[${m.id}]${c.reset} ${c.bGreen}+${m.points} pts${c.reset}`);
      } else {
        this.log("warn", `Mission [${m.id}]: ${res.reason || "not ready"}`);
      }
      results.push({ id: m.id, ...res });
    }
    return results;
  }

  async getOpenPositions() {
    const acc = await getAccount(this.address);
    return Array.isArray(acc?.positions) ? acc.positions : [];
  }
}
