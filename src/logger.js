// Zero-dependency ANSI terminal styling
export const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",

  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",

  bRed: "\x1b[91m",
  bGreen: "\x1b[92m",
  bYellow: "\x1b[93m",
  bBlue: "\x1b[94m",
  bMagenta: "\x1b[95m",
  bCyan: "\x1b[96m",
  bWhite: "\x1b[97m",

  tagInfo: (t) => `\x1b[44m\x1b[97m\x1b[1m ${t} \x1b[0m`,
  tagOk: (t) => `\x1b[42m\x1b[97m\x1b[1m ${t} \x1b[0m`,
  tagWarn: (t) => `\x1b[43m\x1b[30m\x1b[1m ${t} \x1b[0m`,
  tagErr: (t) => `\x1b[41m\x1b[97m\x1b[1m ${t} \x1b[0m`,
  tagPurple: (t) => `\x1b[45m\x1b[97m\x1b[1m ${t} \x1b[0m`,
};

export function shortAddr(addr) {
  return `${addr.slice(0, 6)}..${addr.slice(-4)}`;
}

export function printBanner() {
  console.log(
    `\n${c.bCyan}${c.bold}╔══════════════════════════════════════════════════════════════╗${c.reset}`
  );
  console.log(
    `${c.bCyan}${c.bold}║${c.reset}  ${c.bWhite}${c.bold}ZAYRO TRADE TESTNET AUTO${c.reset}  ${c.dim}│${c.reset}  ${c.bGreen}GIWA Sepolia (91342)${c.reset}           ${c.bCyan}${c.bold}║${c.reset}`
  );
  console.log(
    `${c.bCyan}${c.bold}╚══════════════════════════════════════════════════════════════╝${c.reset}`
  );
}
