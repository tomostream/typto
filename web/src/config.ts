export const APP_NAME = "Typto";
export const APP_URL = "https://typto.fun";

export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 8453);
export const IS_TESTNET = CHAIN_ID === 84532;
export const CHAIN_NAME = IS_TESTNET ? "Base Sepolia" : "Base";

export const RPC_URL =
  import.meta.env.VITE_BASE_RPC_URL ||
  (IS_TESTNET ? "https://sepolia.base.org" : "https://mainnet.base.org");

export const BASESCAN_URL = IS_TESTNET
  ? "https://sepolia.basescan.org"
  : "https://basescan.org";

export const SOURCIFY_BASE_URL = "https://repo.sourcify.dev/8453";

export const WALLETCONNECT_PROJECT_ID =
  import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || "00000000000000000000000000000000";

export const KEYCAP_ROUTER_ADDRESS = (import.meta.env.VITE_KEYCAP_ROUTER_ADDRESS ||
  "0x4259b8BbA42A0D7443105396d533Ad9d72602E6b") as `0x${string}`;

export const DEAD_BURN_ADDRESS =
  "0x000000000000000000000000000000000000dEaD" as `0x${string}`;

export const CONTRACTS = {
  keycap: (import.meta.env.VITE_KEYCAP_ADDRESS || "") as `0x${string}` | "",
  keycapRouter: KEYCAP_ROUTER_ADDRESS,
  issues: (import.meta.env.VITE_ISSUES_ADDRESS || "") as `0x${string}` | "",
  renderer: (import.meta.env.VITE_RENDERER_ADDRESS || "") as `0x${string}` | "",
};

export const CONTRACTS_DEPLOYED = Boolean(
  CONTRACTS.keycap && CONTRACTS.issues && CONTRACTS.renderer
);

export const MINT_START_UTC = "2026-12-24T09:00:00Z";
export const SHEET_START_UTC = "2026-12-24T12:00:00Z";
export const MINT_START_MS = Date.parse(MINT_START_UTC);
export const SHEET_START_MS = Date.parse(SHEET_START_UTC);
export const DAY_DURATION_MS = 24 * 60 * 60 * 1000;

export const KEYCAP_PRICE_ETH = "0.0006";
export const KEYCAP_PRICE_USD_APPROX = "$2";
export const ISSUE_PRICE_ETH = "0.0003";
export const ISSUE_PRICE_USD_APPROX = "$1";
export const MAX_KEYCAP_STACK = 10;
export const GENESIS_KEYCAP_MAX = 20;
export const MAX_GLYPHS_PER_DAY = 5;
export const MARGIN_MAX_MESSAGES = 200;

// Silent Base Builder Code attribution (ERC-8021)
export const BUILDER_CODE = "bc_bhucvgk1";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

export const LINKS = {
  authorX: "https://x.com/tomo_stream",
  basePaint: "https://basepaint.xyz/",
  github: "https://github.com/tomostream/typto",
};

// OpenSea collection links (leave empty until collections exist; navbar shows "At launch")
export const OPENSEA_KEYCAP_URL = (import.meta.env.VITE_OPENSEA_KEYCAP_URL || "").trim();
export const OPENSEA_ISSUES_URL = (import.meta.env.VITE_OPENSEA_ISSUES_URL || "").trim();
