import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { fallback, http } from "wagmi";
import { base, baseSepolia } from "wagmi/chains";
import { APP_NAME, IS_TESTNET, RPC_URL, WALLETCONNECT_PROJECT_ID } from "../config";

export const targetChain = IS_TESTNET ? baseSepolia : base;

export const wagmiConfig = getDefaultConfig({
  appName: APP_NAME,
  projectId: WALLETCONNECT_PROJECT_ID,
  chains: IS_TESTNET ? [baseSepolia, base] : [base, baseSepolia],
  transports: {
    [base.id]: fallback([
      http(IS_TESTNET ? "https://mainnet.base.org" : RPC_URL),
      http("https://base-rpc.publicnode.com"),
    ]),
    [baseSepolia.id]: http(IS_TESTNET ? RPC_URL : "https://sepolia.base.org"),
  },
  ssr: false,
});
