/**
 * Single central $TYPTO token config (Uniswap V4 on Base Mainnet).
 */
export const TOKEN_CONFIG = {
  enabled: true,
  name: "Type Together",
  symbol: "TYPTO",
  address: "0x016b77a95fCEaE9271E85C8e89501Ec5001AccCC" as `0x${string}` | null,
  pairAddress: "0x9527e9ceb9dff0e702796224f151ba7c0918c8e80ddcb378258b9acbf901dfb3" as `0x${string}` | null,
  decimals: 18,
  chainId: 8453, // Base Mainnet
  poolKey: {
    currency0: "0x0000000000000000000000000000000000000000" as `0x${string}`,
    currency1: "0x016b77a95fCEaE9271E85C8e89501Ec5001AccCC" as `0x${string}`,
    fee: 0,
    tickSpacing: 200,
    hooks: "0x5E320eA6278107968C119942E57d876c5F922AcC" as `0x${string}`,
  },
  poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b" as `0x${string}`,
  universalRouter: "0x6ff5693b99212da76ad316178a184ab56d299b43" as `0x${string}`,
  v4Quoter: "0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47" as `0x${string}`,
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as `0x${string}`,
  imageUrl: "/typto-token.svg" as string | null,
} as const;

/** Live only when explicitly enabled AND a token contract address is set. */
export const TOKEN_LIVE: boolean = TOKEN_CONFIG.enabled && TOKEN_CONFIG.address !== null;

/** Ticker label for UI, falls back to the nav label while pending. */
const SYMBOL: string = TOKEN_CONFIG.symbol;
export const TOKEN_TICKER: string = SYMBOL ? "$" + SYMBOL.replace(/^\$/, "") : "$Typto";
