import { ZAYRO_API_BASE } from "./config.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Call Zayro GIWA relayer API with timeout & automatic retry on 5xx/network errors.
 * Marks transient network/5xx errors with `transient: true` so callers never treat them as hard refusals.
 */
export async function apiRequest(path, body = undefined, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${ZAYRO_API_BASE}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      if (res.status >= 500 && attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        return {
          ok: false,
          transient: res.status >= 500,
          status: res.status,
          reason: text || `HTTP ${res.status}`,
        };
      }
      if (!res.ok) {
        return {
          ...parsed,
          ok: false,
          transient: res.status >= 500,
          status: res.status,
          reason: parsed?.reason || parsed?.error || parsed?.message || `HTTP ${res.status}`,
        };
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
      }
    }
  }
  return {
    ok: false,
    transient: true,
    reason: lastErr?.message || "Network error",
  };
}

export const getHealth = () => apiRequest("/health");
export const getAccount = (address) => apiRequest(`/account/${address}`);
export const getSwapLimit = (address) => apiRequest(`/swap/${address}`);
export const submitSwapHash = (hash) => apiRequest("/swap", { hash });
export const registerSession = (payload) => apiRequest("/session-key", payload);
export const openPositionApi = (payload) => apiRequest("/open", payload);
export const closePositionApi = (payload) => apiRequest("/close", payload);
export const getMissions = (address) => apiRequest(`/missions/${address}`);
export const claimMissionApi = (payload) => apiRequest("/missions/claim", payload);
export const getPoints = (address) => apiRequest(`/points/${address}`);
export const bindReferralApi = (payload) => apiRequest("/referral/bind", payload);
export const getReferralCodeApi = (payload) => apiRequest("/referral/code", payload);
export const claimReferralApi = (payload) => apiRequest("/referral/claim", payload);
export const getNamesApi = () => apiRequest("/names");
export const setNameApi = (payload) => apiRequest("/names", payload);
export const spinCaseApi = (payload) => apiRequest("/cases", payload);
