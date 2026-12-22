// Supabase Edge Function: sign-keycap-mint
// Verifies Cloudflare Turnstile token + per-wallet cooldown, then signs an EIP-191 ECDSA mint permit
// for TyptoKeycap.sol: keccak256(abi.encodePacked(contractAddress, chainId, minter, deadline, nonce))

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { privateKeyToAccount } from "https://esm.sh/viem@2.21.54/accounts";
import { encodePacked, isAddress, keccak256 } from "https://esm.sh/viem@2.21.54";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const COOLDOWN_SECONDS = 12 * 60 * 60; // 12 hours
const PERMIT_TTL_SECONDS = 5 * 60;     // 5 minutes

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const { walletAddress, turnstileToken } = await req.json();

    if (!walletAddress || !isAddress(walletAddress)) {
      return json({ error: "Valid walletAddress is required" }, 400);
    }

    const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
    if (turnstileSecret) {
      if (!turnstileToken || typeof turnstileToken !== "string") {
        return json({ error: "Turnstile verification token required" }, 400);
      }
      const verifyBody = new URLSearchParams({
        secret: turnstileSecret,
        response: turnstileToken,
      });
      const cfRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: verifyBody,
      });
      const cfJson = await cfRes.json();
      if (!cfJson.success) {
        return json({ error: "Human verification failed. Please retry." }, 403);
      }
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const signerPrivateKey = Deno.env.get("KEYCAP_SIGNER_PRIVATE_KEY") as `0x${string}` | undefined;
    const keycapContract = Deno.env.get("KEYCAP_CONTRACT_ADDRESS") as `0x${string}` | undefined;
    const chainId = BigInt(Deno.env.get("CHAIN_ID") ?? "8453");

    if (!supabaseUrl || !supabaseServiceKey || !signerPrivateKey || !keycapContract) {
      return json({ error: "Mint signer environment not configured" }, 500);
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const normalizedWallet = walletAddress.toLowerCase();

    // Check per-wallet cooldown
    const cutoffIso = new Date(Date.now() - COOLDOWN_SECONDS * 1000).toISOString();
    const { data: recent, error: recentErr } = await supabase
      .from("keycap_mint_nonces")
      .select("issued_at")
      .eq("wallet_address", normalizedWallet)
      .gte("issued_at", cutoffIso)
      .order("issued_at", { ascending: false })
      .limit(1);

    if (recentErr) {
      return json({ error: "Could not verify cooldown state" }, 500);
    }
    if (recent && recent.length > 0) {
      return json({ error: "Wallet cooldown active. Max 1 Keycap mint per 12 hours." }, 429);
    }

    const deadline = BigInt(Math.floor(Date.now() / 1000) + PERMIT_TTL_SECONDS);
    const expiresIso = new Date(Number(deadline) * 1000).toISOString();

    const { data: inserted, error: insertErr } = await supabase
      .from("keycap_mint_nonces")
      .insert({
        wallet_address: normalizedWallet,
        expires_at: expiresIso,
      })
      .select("nonce")
      .single();

    if (insertErr || !inserted) {
      return json({ error: "Failed to allocate mint nonce" }, 500);
    }

    const nonce = BigInt(inserted.nonce);
    const hash = keccak256(
      encodePacked(
        ["address", "uint256", "address", "uint256", "uint256"],
        [keycapContract, chainId, walletAddress as `0x${string}`, deadline, nonce]
      )
    );

    const account = privateKeyToAccount(signerPrivateKey);
    const signature = await account.signMessage({ message: { raw: hash } });

    return json({
      deadline: deadline.toString(),
      nonce: nonce.toString(),
      signature,
      signer: account.address,
    }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return json({ error: message }, 500);
  }
});

function json(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}
