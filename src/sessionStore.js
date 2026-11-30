import fs from "node:fs";
import path from "node:path";

const STORE_PATH = path.resolve(process.cwd(), ".zayro-sessions.json");
const SWAP_STORE_PATH = path.resolve(process.cwd(), ".zayro-swaps.json");

function loadJsonStore(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
    throw new Error("Store root is not a JSON object");
  } catch {
    const backup = `${filePath}.corrupt.${Date.now()}`;
    try {
      fs.renameSync(filePath, backup);
    } catch {
      // ignore backup failure
    }
    return {};
  }
}

function saveJsonStore(filePath, data) {
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

export function loadSessions() {
  return loadJsonStore(STORE_PATH);
}

export function getSavedSessionKey(walletAddress) {
  const store = loadSessions();
  const key = store[walletAddress.toLowerCase()];
  return typeof key === "string" && /^0x[0-9a-fA-F]{64}$/.test(key) ? key : null;
}

export function saveSessionKey(walletAddress, sessionPrivateKey) {
  const store = loadSessions();
  store[walletAddress.toLowerCase()] = sessionPrivateKey;
  saveJsonStore(STORE_PATH, store);
}

export function getPendingSwap(walletAddress) {
  const store = loadJsonStore(SWAP_STORE_PATH);
  const hash = store[walletAddress.toLowerCase()];
  return typeof hash === "string" && /^0x[0-9a-fA-F]{64}$/.test(hash) ? hash : null;
}

export function savePendingSwap(walletAddress, hash) {
  const store = loadJsonStore(SWAP_STORE_PATH);
  store[walletAddress.toLowerCase()] = hash;
  saveJsonStore(SWAP_STORE_PATH, store);
}

export function clearPendingSwap(walletAddress) {
  const store = loadJsonStore(SWAP_STORE_PATH);
  if (walletAddress.toLowerCase() in store) {
    delete store[walletAddress.toLowerCase()];
    saveJsonStore(SWAP_STORE_PATH, store);
  }
}
