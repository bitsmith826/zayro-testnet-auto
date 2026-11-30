import { defineChain, parseAbi } from "viem";

export const GIWA_CHAIN_ID = 91342;
export const GIWA_RPC_DEFAULT = "https://sepolia-rpc.giwa.io";
export const ETH_SEPOLIA_RPC_DEFAULT = "https://ethereum-sepolia-rpc.publicnode.com";
export const GIWA_EXPLORER = "https://sepolia-explorer.giwa.io";
export const ZAYRO_API_BASE = "https://zayro.trade/api-giwa";

export const FAUCET_URLS = [
  "https://faucet.lambda256.io/giwa-sepolia",
  "https://faucet.giwa.io",
  "https://www.alchemy.com/faucets/giwa-sepolia",
];
export const BRIDGE_URL = "https://sepolia-bridge.giwa.io/";

export const CONTRACTS = {
  exchange: "0x77b52F32958d2b62BfB6FB090EFd572e5c547f7B",
  orders: "0x7C24FE052B983925cE64bb6e1Ef4A05F02dAB18a",
  sessionKeys: "0x33afd8645F67aE0587e2Fd2bBbF21B1dc7E72826",
  staking: "0x0ebc5Da986cE4Af4Bbdc754DBcC990B8105601eE",
  token: "0xb075A37c43FBfD45239166E3AFBf752A9A533355", // ZAYRO (18 decimals)
  usdc: "0x05B6832C2AF2F85d016D851f18a733463a709810",  // Test USDC (6 decimals)
  quoteBook: "0xfFd8216C75F7b7445A8d6A15Aa65ED359772A20F",
};

export const USDC_DECIMALS = 6;
export const ZAYRO_DECIMALS = 18;
export const MIN_DEPOSIT_USDC = 10;
export const SESSION_DAYS = 29;
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export const INSTRUMENTS = {
  BTC: 0,
  ETH: 1,
  SOL: 2,
  XRP: 3,
};

export function makeGiwaChain(rpcUrl = GIWA_RPC_DEFAULT) {
  return defineChain({
    id: GIWA_CHAIN_ID,
    name: "GIWA Sepolia",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: {
      default: { http: [rpcUrl] },
    },
    blockExplorers: {
      default: { name: "GIWA Explorer", url: GIWA_EXPLORER },
    },
    testnet: true,
  });
}

export const ERC20_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const EXCHANGE_ABI = parseAbi([
  "function balances(address account) view returns (uint256)",
  "function queuedOf(address account) view returns (uint256)",
  "function deposit(uint256 amount)",
  "function withdraw(uint256 amount)",
]);

export const SESSION_KEYS_ABI = parseAbi([
  "function nonces(address user) view returns (uint256)",
  "function isValidSessionKey(address user, address key) view returns (bool)",
]);

export const STAKING_ABI = parseAbi([
  "function staked(address account) view returns (uint256)",
  "function earned(address account) view returns (uint256)",
  "function stake(uint256 amount)",
  "function unstake(uint256 amount)",
  "function claim()",
]);

export const EIP712_TYPES = {
  RegisterSessionKey: [
    { name: "user", type: "address" },
    { name: "sessionKey", type: "address" },
    { name: "feeAddress", type: "address" },
    { name: "expiry", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
  OpenIntent: [
    { name: "user", type: "address" },
    { name: "instrumentId", type: "uint32" },
    { name: "isLong", type: "bool" },
    { name: "fromQueued", type: "bool" },
    { name: "leverage", type: "uint32" },
    { name: "margin", type: "uint128" },
    { name: "limitPrice", type: "uint256" },
    { name: "deadline", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
  CloseIntent: [
    { name: "user", type: "address" },
    { name: "positionId", type: "uint256" },
    { name: "limitPrice", type: "uint256" },
    { name: "deadline", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
};
