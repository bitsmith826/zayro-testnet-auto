import { createPublicClient, formatEther, formatUnits, http } from "viem";
import { sepolia } from "viem/chains";
import {
  CONTRACTS,
  ERC20_ABI,
  ETH_SEPOLIA_RPC_DEFAULT,
  EXCHANGE_ABI,
  GIWA_RPC_DEFAULT,
  SESSION_KEYS_ABI,
  STAKING_ABI,
  USDC_DECIMALS,
  ZAYRO_DECIMALS,
  makeGiwaChain,
  FAUCET_URLS,
  BRIDGE_URL,
} from "./config.js";
import { getAccount, getHealth, getMissions, getPoints, getSwapLimit } from "./api.js";

function safeBigInt(val) {
  try {
    if (val === undefined || val === null) return null;
    return BigInt(val);
  } catch {
    return null;
  }
}

/**
 * Inspect wallet balances across GIWA Sepolia, Ethereum Sepolia, and Zayro contracts/API.
 */
export async function checkWalletStatus(address, sessionAddress = null, opts = {}) {
  const giwaRpc = opts.giwaRpc || GIWA_RPC_DEFAULT;
  const sepoliaRpc = opts.sepoliaRpc || ETH_SEPOLIA_RPC_DEFAULT;

  const giwaClient = createPublicClient({
    chain: makeGiwaChain(giwaRpc),
    transport: http(giwaRpc, { timeout: 15000, retryCount: 3, retryDelay: 1500 }),
  });
  const sepoliaClient = createPublicClient({
    chain: sepolia,
    transport: http(sepoliaRpc, { timeout: 15000, retryCount: 2, retryDelay: 1000 }),
  });

  const [
    giwaEthWei,
    sepoliaEthWei,
    walletUsdcRaw,
    exchangeUsdcRaw,
    queuedUsdcRaw,
    zayroRaw,
    stakedZayroRaw,
    earnedUsdcRaw,
    sessionValid,
    health,
    account,
    swapLimit,
    points,
    missions,
  ] = await Promise.all([
    giwaClient.getBalance({ address }).catch(() => null),
    sepoliaClient.getBalance({ address }).catch(() => null),
    giwaClient.readContract({ address: CONTRACTS.usdc, abi: ERC20_ABI, functionName: "balanceOf", args: [address] }).catch(() => null),
    giwaClient.readContract({ address: CONTRACTS.exchange, abi: EXCHANGE_ABI, functionName: "balances", args: [address] }).catch(() => null),
    giwaClient.readContract({ address: CONTRACTS.exchange, abi: EXCHANGE_ABI, functionName: "queuedOf", args: [address] }).catch(() => null),
    giwaClient.readContract({ address: CONTRACTS.token, abi: ERC20_ABI, functionName: "balanceOf", args: [address] }).catch(() => null),
    giwaClient.readContract({ address: CONTRACTS.staking, abi: STAKING_ABI, functionName: "staked", args: [address] }).catch(() => null),
    giwaClient.readContract({ address: CONTRACTS.staking, abi: STAKING_ABI, functionName: "earned", args: [address] }).catch(() => null),
    sessionAddress
      ? giwaClient.readContract({ address: CONTRACTS.sessionKeys, abi: SESSION_KEYS_ABI, functionName: "isValidSessionKey", args: [address, sessionAddress] }).catch(() => null)
      : Promise.resolve(false),
    getHealth(),
    getAccount(address),
    getSwapLimit(address),
    getPoints(address),
    getMissions(address),
  ]);

  const rpcError =
    giwaEthWei === null ||
    walletUsdcRaw === null ||
    exchangeUsdcRaw === null ||
    zayroRaw === null ||
    stakedZayroRaw === null ||
    sessionValid === null;

  const apiError = health?.ok === false || points?.ok === false;

  const giwaEth = giwaEthWei !== null ? Number(formatEther(giwaEthWei)) : null;
  const sepoliaEth = sepoliaEthWei !== null ? Number(formatEther(sepoliaEthWei)) : null;
  const minSwapWei = safeBigInt(health?.swap?.minWei);
  const minSwapEth = minSwapWei !== null ? Number(formatEther(minSwapWei)) : 0.001;

  let fundingAdvice = "OK - GIWA ETH cukup untuk gas & swap.";
  if (giwaEth === null) {
    fundingAdvice = "Gagal cek RPC GIWA Sepolia.";
  } else if (giwaEth < 0.0001) {
    if (sepoliaEth !== null && sepoliaEth > 0.005) {
      fundingAdvice = `GIWA ETH rendah (${giwaEth.toFixed(6)}). Ada ${sepoliaEth.toFixed(4)} Sepolia ETH — bisa BRIDGE via ${BRIDGE_URL} atau klaim faucet ${FAUCET_URLS[0]}`;
    } else {
      fundingAdvice = `GIWA ETH rendah (${giwaEth.toFixed(6)}) & Sepolia ETH rendah (${sepoliaEth !== null ? sepoliaEth.toFixed(4) : "?"}). Klaim faucet dulu: ${FAUCET_URLS[0]}`;
    }
  } else if (giwaEth < minSwapEth + 0.0003) {
    fundingAdvice = `GIWA ETH ada (${giwaEth.toFixed(6)} ETH) cukup untuk gas, tapi kurang untuk min swap (${minSwapEth} ETH).`;
  }

  const swapLeftRaw = safeBigInt(swapLimit?.left);

  return {
    address,
    rpcError,
    apiError,
    giwaEth,
    sepoliaEth,
    fundingAdvice,
    walletUsdc: walletUsdcRaw !== null ? Number(formatUnits(walletUsdcRaw, USDC_DECIMALS)) : 0,
    exchangeUsdc: exchangeUsdcRaw !== null ? Number(formatUnits(exchangeUsdcRaw, USDC_DECIMALS)) : 0,
    queuedUsdc: queuedUsdcRaw !== null ? Number(formatUnits(queuedUsdcRaw, USDC_DECIMALS)) : 0,
    zayroToken: zayroRaw !== null ? Number(formatUnits(zayroRaw, ZAYRO_DECIMALS)) : 0,
    stakedZayro: stakedZayroRaw !== null ? Number(formatUnits(stakedZayroRaw, ZAYRO_DECIMALS)) : 0,
    earnedUsdc: earnedUsdcRaw !== null ? Number(formatUnits(earnedUsdcRaw, USDC_DECIMALS)) : 0,
    sessionValid: Boolean(sessionValid),
    swapOpen: Boolean(health?.swap?.open),
    swapDailyUsdc: Number(health?.swap?.dailyUsdc ?? 10000),
    swapLeftUsdc: swapLeftRaw !== null ? Number(formatUnits(swapLeftRaw, USDC_DECIMALS)) : null,
    tradingPaused: Boolean(points?.rules?.tradingPaused),
    positions: Array.isArray(account?.positions) ? account.positions : [],
    points: typeof points?.points === "number" ? points.points : 0,
    missions: Array.isArray(missions?.missions) ? missions.missions : [],
    health,
  };
}
