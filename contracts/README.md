# Typto Smart Contracts

Three minimal, auditable Solidity contracts for Typto on Base:

1. `TyptoKeycap.sol` (ERC-721 + ERC-2981 5% royalty): 20 free Genesis Keycaps + 1 Keycap/hour drip capped at 10 stacked slots, `0.0006 ETH` mint price, max 1 per tx, toggleable ECDSA anti-sniper signature, and per-wallet cooldown.
2. `TyptoIssues.sol` (ERC-1155 + Daily 25x25 Sheet): permanent no-overwrite glyph commitments (max 5 glyphs per Keycap per day), 24h unlimited Open Edition mint at `0.0003 ETH`, and isolated 90% Typist / 10% protocol ETH revenue split via pull-based `claimEarnings`.
3. `TyptoRenderer.sol` (Read-only SVG Generator): renders the 625-cell 25x25 Sheet directly on-chain into a crisp 1:1 monochrome SVG (`1000x1000`).

## Launch Schedule (UTC)
- `MINT_START`: `1798102800` (`2026-12-24T09:00:00Z`)
- `SHEET_START`: `1798113600` (`2026-12-24T12:00:00Z`)

## Run Tests
```bash
forge test -vv
```

## Deploy to Base Sepolia
```bash
export TREASURY=0xYourTreasuryAddress
export ROYALTY_RECEIVER=0xYourRoyaltyReceiverAddress
export SIGNER=0xYourTurnstileSignerAddress
export MINT_START=1798102800
export SHEET_START=1798113600
export SIGNATURE_REQUIRED=false
export BASE_SEPOLIA_RPC_URL="https://base-sepolia.g.alchemy.com/v2/YOUR_KEY"
export BASESCAN_API_KEY="YOUR_BASESCAN_KEY"

forge script script/Deploy.s.sol:DeployTypto \
  --rpc-url base_sepolia \
  --private-key "$DEPLOYER_PK" \
  --broadcast \
  --verify
```

## Deploy to Base Mainnet
```bash
export TREASURY=0xYourTreasuryAddress
export ROYALTY_RECEIVER=0xYourRoyaltyReceiverAddress
export SIGNER=0xYourTurnstileSignerAddress
export MINT_START=1798102800
export SHEET_START=1798113600
export SIGNATURE_REQUIRED=true
export BASE_MAINNET_RPC_URL="https://base-mainnet.g.alchemy.com/v2/YOUR_KEY"
export BASESCAN_API_KEY="YOUR_BASESCAN_KEY"

forge script script/Deploy.s.sol:DeployTypto \
  --rpc-url base \
  --private-key "$DEPLOYER_PK" \
  --broadcast \
  --verify
```

## Manual Basescan Verification Commands
```bash
# 1. TyptoRenderer
forge verify-contract <RENDERER_ADDRESS> src/TyptoRenderer.sol:TyptoRenderer \
  --chain base --etherscan-api-key "$BASESCAN_API_KEY"

# 2. TyptoKeycap
forge verify-contract <KEYCAP_ADDRESS> src/TyptoKeycap.sol:TyptoKeycap \
  --chain base --etherscan-api-key "$BASESCAN_API_KEY" \
  --constructor-args $(cast abi-encode "constructor(address,address,address,uint256,bool)" "$TREASURY" "$ROYALTY_RECEIVER" "$SIGNER" "$MINT_START" true)

# 3. TyptoIssues
forge verify-contract <ISSUES_ADDRESS> src/TyptoIssues.sol:TyptoIssues \
  --chain base --etherscan-api-key "$BASESCAN_API_KEY" \
  --constructor-args $(cast abi-encode "constructor(address,address,address,address,uint256)" "<KEYCAP_ADDRESS>" "<RENDERER_ADDRESS>" "$TREASURY" "$ROYALTY_RECEIVER" "$SHEET_START")
```
