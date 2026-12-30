# hyperliquid-reader

Read-only Hyperliquid market-data reader with a bundled, zero-dependency Node.js CLI (`scripts/hyperliquid.mjs`).

## What it does

Reads [Hyperliquid](https://app.hyperliquid.xyz)'s **public info API** (`POST https://api.hyperliquid.xyz/info`) — no API key, no wallet, no login, no external packages, no scraping. Capabilities:

- **Perp markets** — mark/oracle/mid price, 24h change, hourly funding + annualized APR, open interest (coins + notional), and 24h volume for every perpetual, including builder-dex (HIP-3) stock, index, and commodity perps such as `xyz:NVDA`
- **Spot markets** — pair price, 24h change, volume, circulating supply, market cap
- **Mids** — current mid price for every perp + spot market in one call
- **Order book** — L2 snapshot, top N levels per side, with spread
- **Candles** — OHLCV history for any interval (1m … 1M)
- **Funding history** — historical hourly funding (rate, APR, premium) per coin
- **Funding compare** — cross-venue predicted funding (Hyperliquid vs Binance vs Bybit), annualized, with spreads — a funding-arbitrage screen

**This skill is read-only and market-data only.** It does NOT read individual accounts, place/modify/cancel orders, or move funds.

## Authentication

None. Hyperliquid's `info` market-data endpoints are fully public — nothing to authenticate.

## Triggers

- "Hyperliquid funding for X", "what's the funding on BTC perp", "HL open interest"
- "Hyperliquid order book for ETH", "HL perp markets", "Hyperliquid spot markets"
- "funding arb Hyperliquid vs Binance", "Hyperliquid candles for SOL"
- "PURR price on Hyperliquid", "Hyperliquid mid prices"
- Any mention of Hyperliquid / app.hyperliquid.xyz / HL DEX in context of reading market data or funding

## Platform

Works on **Claude Code**, **OpenAI Codex**, **Orca**, and any CLI-based agent on Linux/macOS/Windows with Node.js >= 24. Does **not** work on Claude.ai — the sandbox restricts outbound network access.

## Setup

```bash
# Choose finance-data-providers when prompted.
npx plugins add xyzuan/finance-skills

# Or install just this skill
npx skills add xyzuan/finance-skills --skill hyperliquid-reader
```

See the [main README](../../../../README.md) for more installation options.

## Prerequisites

- Node.js >= 24 (uses built-in `fetch`; zero npm install required)

No API key, no wallet, no global CLI install.

## Reference files

- `scripts/hyperliquid.mjs` — Standalone zero-dependency Node.js CLI
- `scripts/hyperliquid.test.mjs` — Unit tests (`node --test scripts/hyperliquid.test.mjs`)
- `references/commands.md` — Complete market-data command reference with all flags, output schemas, and analyst workflows
