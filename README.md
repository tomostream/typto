<p align="center"><img src="./brand/typto-x-banner-1500x500.png" alt="Typto" width="100%" /></p>

<h1 align="center">Typto</h1>

<p align="center"><strong>Type together and earn together on Base.</strong><br/>A collaborative platform to liven up NFTs on Base by writing together.</p>

<p align="center">
  <a href="https://typto.fun"><img src="https://img.shields.io/badge/Live%20Site-typto.fun-0A0A0A?style=flat-square&labelColor=FAFAFA" alt="Live Site: typto.fun" /></a>
  <img src="https://img.shields.io/badge/Network-Base%20Mainnet-0A0A0A?style=flat-square&labelColor=FAFAFA" alt="Network: Base Mainnet" />
  <img src="https://img.shields.io/badge/Contracts-Solidity%200.8.24-0A0A0A?style=flat-square&labelColor=FAFAFA" alt="Contracts: Solidity 0.8.24" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-0A0A0A?style=flat-square&labelColor=FAFAFA" alt="License: MIT" /></a>
</p>

<p align="center">
  <a href="https://typto.fun">Website</a> &middot;
  <a href="https://typto.fun/sheet">Sheet</a> &middot;
  <a href="https://typto.fun/keycap">Keycap</a> &middot;
  <a href="https://typto.fun/token">$TYPTO</a> &middot;
  <a href="https://typto.fun/docs">Docs</a> &middot;
  <a href="https://x.com/tomo_stream">X</a>
</p>

---

## Overview

Typto is a daily collaborative typewriter on Base. Every day, Keycap holders write together on one shared 25x25 monochrome Sheet. Each glyph is stamped permanently on-chain and can never be overwritten. When the day ends, the finished Sheet locks into a 1:1 Issue rendered fully on-chain as SVG, and collectors can mint it as a 24 hour Open Edition.

Most of what collectors pay flows back to the people who did the writing. 90% of every Issue mint is shared among the Typists who contributed to that Sheet.

## How It Works

| Step | Stage | What happens |
| :--: | :-- | :-- |
| `01` | **Mint Keycap** | Mint a Keycap via `TyptoKeycapRouter` (0.0006 ETH + direct `$TYPTO` burn) to unlock 5 glyphs per day on the shared grid. |
| `02` | **Typing Together** | Stamp permanent letters on the 25x25 Sheet with up to 125 Typists. |
| `03` | **Open Public Mint** | Every completed Sheet locks at 12:00 UTC into a 24h public Open Edition Issue (0.0003 ETH). |
| `04` | **Split to Contributors** | 90% of Issue mint sales go to the Typists who typed that Sheet, claimable on Base. |

## Base Mainnet Smart Contracts

| Contract | Standard / Role | Address |
| :-- | :-- | :-- |
| TyptoKeycapRouter | Keycap mint router (0.0006 ETH + direct `$TYPTO` burn to `0x...dEaD`, 12h user cooldown) | [`0x4259b8BbA42A0D7443105396d533Ad9d72602E6b`](https://basescan.org/address/0x4259b8BbA42A0D7443105396d533Ad9d72602E6b#code) ([Sourcify](https://repo.sourcify.dev/8453/0x4259b8BbA42A0D7443105396d533Ad9d72602E6b)) |
| TyptoKeycap | ERC-721 + ERC-2981 + ERC-7572 | [`0x0C27570F98Ab56b16d1B544c9a42B3290b81CA69`](https://basescan.org/address/0x0C27570F98Ab56b16d1B544c9a42B3290b81CA69#code) |
| TyptoIssuesV2 | ERC-1155 + ERC-2981 + ERC-7572 (upgradeable renderer + chronological stamp log) | [`0xF0987d750018e07BbE91669ad97F9CD64EcEA786`](https://basescan.org/address/0xF0987d750018e07BbE91669ad97F9CD64EcEA786#code) ([Sourcify](https://repo.sourcify.dev/8453/0xF0987d750018e07BbE91669ad97F9CD64EcEA786)) |
| TyptoRendererV2 | Pure on-chain 1:1 SVG cover + animated HTML typewriter replay | [`0xA72e3f7FCD5a94818fBb88E6536546d73566Fbbb`](https://basescan.org/address/0xA72e3f7FCD5a94818fBb88E6536546d73566Fbbb#code) ([Sourcify](https://repo.sourcify.dev/8453/0xA72e3f7FCD5a94818fBb88E6536546d73566Fbbb)) |
| TyptoIssues (V1 Legacy) | Archived V1 Issues contract (Day 1 snapshot migrated to V2) | [`0xd20253c5cE6E59126F937691ab5e46a0C201dCAA`](https://basescan.org/address/0xd20253c5cE6E59126F937691ab5e46a0C201dCAA#code) |
| `$TYPTO` (Type Together) | ERC-20 token (18 decimals) | [`0x016b77a95fCEaE9271E85C8e89501Ec5001AccCC`](https://basescan.org/address/0x016b77a95fCEaE9271E85C8e89501Ec5001AccCC) |

| Role | Address |
| :-- | :-- |
| Treasury | [`0x076fFb075AcF533Ebcb74DB0C7CCfb725cc14e6b`](https://basescan.org/address/0x076fFb075AcF533Ebcb74DB0C7CCfb725cc14e6b) |
| Royalty Receiver (5%) | [`0xBb5dFDc8F170ba10ec461214311c796FAC21f127`](https://basescan.org/address/0xBb5dFDc8F170ba10ec461214311c796FAC21f127) |

Deployment transactions and parameters are recorded in [`contracts/deployments/base-mainnet.json`](./contracts/deployments/base-mainnet.json).

## Key Mechanics

| Mechanic | Detail |
| :-- | :-- |
| Sheet | 25x25 grid (625 cells), one new Sheet per day |
| Daily quota | 5 permanent glyphs per Keycap per day |
| Permanence | No overwrite; a stamped cell stays forever |
| Genesis Keycaps | 20 Genesis Keycaps for Day 1 community seeding |
| Drip supply | Opens with 1 slot, then +1 slot per hour, capped at 10 stacked slots |
| Keycap mint | `0.0006 ETH` + direct `$TYPTO` burn to `0x0000...dEaD` via `TyptoKeycapRouter` (currently `156,000 TYPTO`, adjustable by owner, zero swap, 12h per-wallet cooldown, max 1 Keycap per transaction) |
| Issue | 24h unlimited Open Edition at 0.0003 ETH per edition |
| Revenue split | 90% to contributing Typists, 10% to the protocol |
| Royalties | 5% ERC-2981 creator fee on secondary sales |
| Margin | Continuous text-only chat with a rolling 200-message history |
| Artwork | 1:1 monochrome SVG cover + animated HTML typewriter replay generated fully on-chain |
| Keycap Mint opens | `2026-12-24 09:00 UTC` |
| Sheet #1 opens | `2026-12-24 12:00 UTC` |

## Repository Layout

```text
typto/
|-- brand/                  Logo, X profile picture and X banner
|-- contracts/              Foundry project
|   |-- src/                TyptoKeycap.sol, TyptoKeycapRouter.sol, TyptoIssues.sol, TyptoRenderer.sol
|   |-- script/             Deploy.s.sol, DeployKeycapRouter.s.sol
|   |-- test/               Typto.t.sol, TyptoKeycapRouter.t.sol
|   |-- deployments/        base-mainnet.json
|   |-- foundry.toml
|   `-- README.md           Contract notes, deploy and verify commands
|-- supabase/               Backend schema and edge function
|   |-- migrations/         001_init.sql
|   `-- functions/          sign-keycap-mint (optional signer)
|-- web/                    React + Vite + wagmi web app
|   |-- public/
|   |-- src/
|   `-- .env.example
|-- LICENSE
`-- README.md
```

## Local Development

### Contracts (Foundry)

Dependencies are not vendored. Install them once after cloning:

```bash
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts
forge build
forge test -vv
```

### Web App

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```

Fill in `.env.local` with the Base contract addresses, an RPC URL and, optionally, your Supabase project URL and anon key. Without Supabase the app falls back to local state.

### Supabase

Create a Supabase project and run [`supabase/migrations/001_init.sql`](./supabase/migrations/001_init.sql) in the SQL editor. It creates the Sheet cells, Margin chat (rolling 200-message history), Issues index, Typist profiles, mint nonce and privacy-friendly page view tables with row level security. The optional `sign-keycap-mint` edge function reads its secrets from environment variables only.

## Credit and Non-Affiliation

Typto is inspired by the spirit of collaborative on-chain art on Base. With warm respect and gratitude, a shoutout to all the artists and co-founders of [BasePaint.xyz](https://basepaint.xyz/) for showing what writing and painting together on-chain can be.

Typto is built independently by [@tomo_stream](https://x.com/tomo_stream) and is not affiliated with, endorsed by, or connected to BasePaint.

## License

Released under the [MIT License](./LICENSE). Copyright (c) 2026 Typto / @tomo_stream.
