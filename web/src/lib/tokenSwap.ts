import {
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  maxUint128,
  maxUint160,
  maxUint256,
  maxUint48,
  type Hex,
  type PublicClient,
} from "viem";
import { TOKEN_CONFIG } from "../config/token";
import { BUILDER_DATA_SUFFIX } from "./builderCode";

const POOL_KEY_COMPONENTS = [
  { name: "currency0", type: "address" },
  { name: "currency1", type: "address" },
  { name: "fee", type: "uint24" },
  { name: "tickSpacing", type: "int24" },
  { name: "hooks", type: "address" },
] as const;

/** Uniswap V4 Quoter on Base Mainnet. quoteExactInputSingle is non-view (runs via eth_call). */
export const V4_QUOTER_ABI = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "poolKey", type: "tuple", components: POOL_KEY_COMPONENTS },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

/** Uniswap Universal Router on Base Mainnet. */
export const UNIVERSAL_ROUTER_ABI = [
  {
    type: "function",
    name: "execute",
    stateMutability: "payable",
    inputs: [
      { name: "commands", type: "bytes" },
      { name: "inputs", type: "bytes[]" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

/** Canonical Permit2 on Base Mainnet. */
export const PERMIT2_ABI = [
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" },
      { name: "nonce", type: "uint48" },
    ],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" },
    ],
    outputs: [],
  },
] as const;

export const ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

/** Universal Router command for Uniswap V4 swaps. */
const COMMAND_V4_SWAP: Hex = "0x10";
/** V4Router actions: SWAP_EXACT_IN_SINGLE (0x06), SETTLE_ALL (0x0c), TAKE_ALL (0x0f). */
const V4_ACTIONS_EXACT_IN_SINGLE: Hex = "0x060c0f";

/**
 * Appends the silent ERC-8021 attribution suffix to raw calldata.
 * Done manually (instead of relying on wallet capabilities) so every browser wallet sends it identically.
 */
export function withBuilderSuffix(data: Hex): Hex {
  return concat([data, BUILDER_DATA_SUFFIX]);
}

/** amountOut * (1 - slippage). slippageBps: 100 = 1%, 300 = 3%, 500 = 5%. */
export function applySlippage(amountOut: bigint, slippageBps: number): bigint {
  const bps = BigInt(Math.max(0, Math.min(10_000, Math.round(slippageBps))));
  return (amountOut * (10_000n - bps)) / 10_000n;
}

function buildV4SwapCalldata(params: {
  zeroForOne: boolean;
  amountIn: bigint;
  amountOutMinimum: bigint;
  deadlineSeconds?: number;
}): Hex {
  if (!TOKEN_CONFIG.address) throw new Error("Token address is not configured.");
  if (params.amountIn <= 0n || params.amountIn > maxUint128) {
    throw new Error("Swap amount is out of range.");
  }
  if (params.amountOutMinimum > maxUint128) {
    throw new Error("Minimum output is out of range.");
  }

  const { poolKey } = TOKEN_CONFIG;
  const swapParams = encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "poolKey", type: "tuple", components: POOL_KEY_COMPONENTS },
          { name: "zeroForOne", type: "bool" },
          { name: "amountIn", type: "uint128" },
          { name: "amountOutMinimum", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    [
      {
        poolKey,
        zeroForOne: params.zeroForOne,
        amountIn: params.amountIn,
        amountOutMinimum: params.amountOutMinimum,
        hookData: "0x",
      },
    ]
  );

  const currencyIn = params.zeroForOne ? poolKey.currency0 : poolKey.currency1;
  const currencyOut = params.zeroForOne ? poolKey.currency1 : poolKey.currency0;

  const settleParams = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    [currencyIn, params.amountIn]
  );
  const takeParams = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    [currencyOut, params.amountOutMinimum]
  );

  const v4Input = encodeAbiParameters(
    [{ type: "bytes" }, { type: "bytes[]" }],
    [V4_ACTIONS_EXACT_IN_SINGLE, [swapParams, settleParams, takeParams]]
  );

  const deadline = BigInt(Math.floor(Date.now() / 1000) + (params.deadlineSeconds ?? 1200));
  const data = encodeFunctionData({
    abi: UNIVERSAL_ROUTER_ABI,
    functionName: "execute",
    args: [COMMAND_V4_SWAP, [v4Input], deadline],
  });
  return withBuilderSuffix(data);
}

/** Buy: native ETH (currency0) -> TYPTO (currency1). Send with value = amountIn. */
export function buildBuyCalldata(params: {
  amountIn: bigint;
  amountOutMinimum: bigint;
}): Hex {
  return buildV4SwapCalldata({
    zeroForOne: true,
    amountIn: params.amountIn,
    amountOutMinimum: params.amountOutMinimum,
  });
}

/** Sell: TYPTO (currency1) -> native ETH (currency0) directly to msg.sender via TAKE_ALL. */
export function buildSellCalldata(params: {
  amountIn: bigint;
  amountOutMinimum: bigint;
}): Hex {
  return buildV4SwapCalldata({
    zeroForOne: false,
    amountIn: params.amountIn,
    amountOutMinimum: params.amountOutMinimum,
  });
}

/** Step 1 of sell approval: ERC-20 approve(Permit2, maxUint256). */
export function buildApprovePermit2Calldata(): Hex {
  const data = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: "approve",
    args: [TOKEN_CONFIG.permit2, maxUint256],
  });
  return withBuilderSuffix(data);
}

/** Step 2 of sell approval: Permit2.approve(token, UniversalRouter, maxUint160, maxUint48). */
export function buildPermit2ApproveRouterCalldata(): Hex {
  if (!TOKEN_CONFIG.address) throw new Error("Token address is not configured.");
  const data = encodeFunctionData({
    abi: PERMIT2_ABI,
    functionName: "approve",
    args: [TOKEN_CONFIG.address, TOKEN_CONFIG.universalRouter, maxUint160, Number(maxUint48)],
  });
  return withBuilderSuffix(data);
}

/** Live quote through Uniswap V4Quoter. Returns null if the quote fails. */
export async function quoteExactInputSingle(
  client: PublicClient,
  side: "buy" | "sell",
  amountIn: bigint
): Promise<bigint | null> {
  if (!TOKEN_CONFIG.address || amountIn <= 0n || amountIn > maxUint128) return null;
  try {
    const { result } = await client.simulateContract({
      address: TOKEN_CONFIG.v4Quoter,
      abi: V4_QUOTER_ABI,
      functionName: "quoteExactInputSingle",
      args: [
        {
          poolKey: TOKEN_CONFIG.poolKey,
          zeroForOne: side === "buy",
          exactAmount: amountIn,
          hookData: "0x",
        },
      ],
    });
    return result[0];
  } catch {
    return null;
  }
}

/** Compact human amount formatting for balances and estimates. */
export function formatAmount(value: bigint, decimals: number, maxFrac = 4): string {
  const s = formatUnits(value, decimals);
  const [int, frac = ""] = s.split(".");
  const trimmed = frac.slice(0, maxFrac).replace(/0+$/, "");
  const intFmt = Number(int).toLocaleString("en-US");
  return trimmed ? `${intFmt}.${trimmed}` : intFmt;
}
