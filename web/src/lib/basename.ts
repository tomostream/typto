import { createPublicClient, getAddress, http, isAddress, namehash, type Address, type Hex } from "viem";
import { base } from "viem/chains";

// Basenames live on Base mainnet regardless of the app's target chain.
const BASENAMES_RPC = "https://mainnet.base.org";
const L2_REVERSE_REGISTRAR: Address = "0x79EA96012eEa67A83431F1701B3dFf7e37F9E282";
const L2_RESOLVER: Address = "0xC6d566A56A1aFf6508b41f6c90ff131615583BCD";
const BASENAMES_REGISTRY: Address = "0xB94704422c2a1E396835A571837Aa5AE53285a95";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const reverseRegistrarAbi = [
  {
    type: "function",
    name: "node",
    stateMutability: "view",
    inputs: [{ name: "addr", type: "address" }],
    outputs: [{ type: "bytes32" }],
  },
] as const;

const registryAbi = [
  {
    type: "function",
    name: "resolver",
    stateMutability: "view",
    inputs: [{ name: "node", type: "bytes32" }],
    outputs: [{ type: "address" }],
  },
] as const;

const resolverAbi = [
  {
    type: "function",
    name: "name",
    stateMutability: "view",
    inputs: [{ name: "node", type: "bytes32" }],
    outputs: [{ type: "string" }],
  },
  {
    type: "function",
    name: "addr",
    stateMutability: "view",
    inputs: [{ name: "node", type: "bytes32" }],
    outputs: [{ type: "address" }],
  },
] as const;

const client = createPublicClient({
  chain: base,
  transport: http(BASENAMES_RPC, { batch: true }),
});

const cache = new Map<string, Promise<string | null>>();
const BASENAME_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.base\.eth$/;

async function lookup(address: Address): Promise<string | null> {
  // 1. Reverse record: L2 Reverse Registrar node -> L2 Resolver name.
  const reverseNode = (await client.readContract({
    address: L2_REVERSE_REGISTRAR,
    abi: reverseRegistrarAbi,
    functionName: "node",
    args: [address],
  })) as Hex;
  const rawName = await client.readContract({
    address: L2_RESOLVER,
    abi: resolverAbi,
    functionName: "name",
    args: [reverseNode],
  });
  const name = String(rawName || "").trim().toLowerCase();
  if (!name || !BASENAME_PATTERN.test(name)) return null;

  // 2. Forward verification: the name must resolve back to the same wallet,
  //    through the resolver the Basenames registry assigns to it.
  const node = namehash(name);
  const resolver = await client.readContract({
    address: BASENAMES_REGISTRY,
    abi: registryAbi,
    functionName: "resolver",
    args: [node],
  });
  if (!resolver || resolver === ZERO_ADDRESS) return null;
  const forward = await client.readContract({
    address: resolver,
    abi: resolverAbi,
    functionName: "addr",
    args: [node],
  });
  if (!forward || forward.toLowerCase() !== address.toLowerCase()) return null;
  return name;
}

/**
 * Resolves the primary Basename (.base.eth) of a wallet on Base, verified by
 * forward resolution. Returns null when the wallet has no primary Basename or
 * the lookup fails. Results are cached per address for the session.
 */
export function resolveBasename(address: string): Promise<string | null> {
  if (!address || !isAddress(address)) return Promise.resolve(null);
  const key = address.toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = lookup(getAddress(address)).catch(() => {
    // Do not cache transient RPC failures.
    cache.delete(key);
    return null;
  });
  cache.set(key, pending);
  return pending;
}

export async function resolveBasenames(addresses: string[]): Promise<Record<string, string | null>> {
  const unique = Array.from(new Set(addresses.filter((a) => a && isAddress(a)).map((a) => a.toLowerCase())));
  const results = await Promise.all(unique.map((a) => resolveBasename(a)));
  const out: Record<string, string | null> = {};
  unique.forEach((a, i) => {
    out[a] = results[i];
  });
  return out;
}
