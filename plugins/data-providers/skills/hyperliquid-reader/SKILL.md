---
name: hyperliquid-reader
description: >
  Read Hyperliquid (app.hyperliquid.xyz) perp and spot market data through a standalone
  zero-dependency Node.js CLI against Hyperliquid's public info API: mark, oracle, and
  mid prices, 24h change, funding rates (hourly and annualized APR), open interest,
  volume, the L2 order book, OHLCV candles, funding history, and cross-venue funding
  comparisons (Hyperliquid vs Binance vs Bybit) for funding arbitrage. Covers crypto
  perps, spot pairs such as HYPE/USDC, and builder-dex (HIP-3) perps on stocks,
  indices, and commodities such as xyz:NVDA or xyz:GOLD. Use this skill whenever the
  user mentions Hyperliquid (HL, HL DEX, hyperliquid.xyz) or asks about its perps,
  spot, funding, open interest, order book, or candles. Read-only market data: no
  account, order, or transfer operations.
---

# Hyperliquid Reader (Read-Only)

Reads [Hyperliquid](https://app.hyperliquid.xyz) — the on-chain perps/spot DEX — for market data using the bundled standalone Node.js CLI at `scripts/hyperliquid.mjs` (Node.js >= 24, zero external dependencies).

**This skill is read-only and market-data only.** It reads Hyperliquid's fully public info API for analysis: market tables, funding, order book, and candles. It does NOT read individual accounts, place/modify/cancel orders, or move funds. The script exposes no write endpoint, so don't look for workarounds.

**How it works**: every command sends `POST https://api.hyperliquid.xyz/info` and normalizes the response. **No API key, no wallet, no login, no global packages, no running app** — the info API is public.

---

## Step 1: Verify the Standalone CLI

Run the bundled CLI from this skill's directory (or pass the full path to `scripts/hyperliquid.mjs`):

```bash
node scripts/hyperliquid.mjs markets --coin BTC -f json
```

- **A BTC row** (`"coin": "BTC"`): ready, proceed to Step 2.
- **Node version error**: requires Node.js 24+ (for built-in `fetch` and ESM).
- **`fetch failed`, or `hyperliquid info 4xx/5xx`**: no network, rate limiting (429), or an API outage. Wait a few seconds and retry once.

---

## Step 2: Identify What the User Needs

| User Request | Command | Key Flags |
|---|---|---|
| Perp markets overview / top by volume | `node scripts/hyperliquid.mjs markets` | `--sort`, `--limit`, `--coin` |
| Stock, index, commodity perps | `node scripts/hyperliquid.mjs markets --dex xyz` | same |
| One perp's price + funding + OI | `node scripts/hyperliquid.mjs markets --coin BTC` | — |
| Spot pairs overview | `node scripts/hyperliquid.mjs spot-markets` | `--sort`, `--limit`, `--pair` |
| All current mid prices | `node scripts/hyperliquid.mjs mids` | `--coin <substring>`, `--limit` |
| Order book for a coin | `node scripts/hyperliquid.mjs book --coin ETH` | `--depth`, `--n-sig-figs` |
| OHLCV candles | `node scripts/hyperliquid.mjs candles --coin BTC --interval 1h` | `--limit` |
| Historical funding for a coin | `node scripts/hyperliquid.mjs funding-history --coin BTC` | `--hours`, `--limit` |
| Funding arb: HL vs Binance vs Bybit | `node scripts/hyperliquid.mjs funding-compare` | `--coin`, `--sort`, `--limit` |

---

## Step 3: Execute the Command

### General pattern

```bash
node scripts/hyperliquid.mjs markets --sort fundingAprPct --limit 15 -f json
node scripts/hyperliquid.mjs funding-compare --sort hlVsBinancePct --limit 20 -f md
node scripts/hyperliquid.mjs candles --coin BTC --interval 4h --limit 50 -f csv
node scripts/hyperliquid.mjs book --coin ETH --depth 5 -f table
```

### Key rules

1. **Symbols**: main-dex perps are bare names (`BTC`, `HYPE`, `kPEPE`). Builder-dex perps are `dex:COIN` (`xyz:NVDA`). Spot pairs are `BASE/USDC` (`HYPE/USDC`). `book` and `candles` accept all three; `funding-history` accepts perps only. Case does not matter. Bitcoin and Ethereum spot trade as the bridged tokens `UBTC/USDC` and `UETH/USDC`.
2. **`markets` is the default lens for "how is X / the market doing"** — it carries mark/oracle/mid price, 24h change, hourly funding + APR, open interest (coins and notional), and 24h volume in one row per perp. Filter with `--coin` for a single asset. It covers only the main dex unless you pass `--dex` or a prefixed coin, so a stock ticker with no prefix is reported as missing; try `--coin xyz:<TICKER>` before saying Hyperliquid does not list it.
3. **Funding is reported two ways** — `fundingHrPct` is the raw hourly rate as a percent; `fundingAprPct` annualizes it (`hourly × 24 × 365`). Lead with APR when comparing carry across assets; use the hourly figure for "what will I pay next hour".
4. **`funding-compare` is the funding-arb screen** — it reads Hyperliquid's `predictedFundings` endpoint, annualizes each venue with its own interval (HL hourly; Binance and Bybit 1h, 4h, or 8h depending on the coin), and reports `hlVsBinancePct` / `hlVsBybitPct` spreads. Default sort ranks by **absolute** HL-vs-Binance spread (widest dislocations first). A positive `hlVsBinancePct` means HL longs pay more than Binance longs. It has no builder-dex perps and omits delisted ones.
5. **`book` defaults to 10 levels per side** — raise `--depth` (max 20) for more, or `--n-sig-figs 2..5` to aggregate price levels. Compute the spread/mid from the top bid and ask.
6. **`candles` pulls the most recent `--limit` candles** of `--interval` (default `1h`, 100 candles). Valid intervals: `1m 3m 5m 15m 30m 1h 2h 4h 8h 12h 1d 3d 1w 1M`. Max 5000. The last candle is still forming. `1w` opens on Thursday and `1M` is a fixed 30-day block, so neither matches calendar periods.
7. **Output is JSON by default**: rows are under `data` in `{"ok":true,"data":[...]}` and errors print to stderr with exit code 1. Pass `-f md`, `-f csv`, `-f table`, or `-f jsonl` for other formats.
8. **`marketCap` on `spot-markets` is unreliable for bridged tokens** (`UBTC`, `UETH`, `KHYPE`, and similar): the API reports a nominal supply, not the amount bridged. Quote it only for tokens native to Hyperliquid such as HYPE or PURR.

### Output columns

- `markets` — `coin`, `markPx`, `midPx`, `oraclePx`, `change24hPct`, `fundingHrPct`, `fundingAprPct`, `openInterest`, `oiNotional`, `dayNtlVlm`, `premiumPct`, `maxLeverage`
- `spot-markets` — `pair`, `coin` (raw API key), `base`, `markPx`, `midPx`, `change24hPct`, `dayNtlVlm`, `circulatingSupply`, `marketCap`, `canonical`
- `mids` — `coin`, `mid`
- `book` — `side`, `level`, `px`, `sz`, `orders`
- `candles` — `time`, `open`, `high`, `low`, `close`, `volume`, `trades`
- `funding-history` — `coin`, `fundingRatePct`, `fundingAprPct`, `premiumPct`, `time`
- `funding-compare` — `coin`, `hlAprPct`, `binanceAprPct`, `bybitAprPct`, `hlVsBinancePct`, `hlVsBybitPct`, `nextHlFunding`

---

## Step 4: Present the Results

1. **Lead with the headline number, then the table.** For `markets --coin BTC`: state mark price, 24h change, funding APR, and open interest in prose first. For a full `markets` dump: lead with the count and the top movers / highest-funding names.
2. **Frame funding in carry terms** — e.g. "BTC perp funding is +10.9% APR (longs pay shorts)". Positive funding ⇒ longs pay shorts; negative ⇒ shorts pay longs.
3. **For `funding-compare`, surface the widest dislocations first** — name the coin, both venues' APRs, and the spread, and remember the spread is annualized; a real arb also pays exchange/withdrawal frictions, so present it as a screen, not a guaranteed edge.
4. **For `book`, report the spread** — best bid, best ask, mid, and spread in bps before (or instead of) dumping every level. Don't paste 20 levels unless asked.
5. **For `candles`, describe the move** — first/last close, high/low, and direction; only show the full OHLCV table when the user wants the series.
6. **Filter aggressively before showing** — `markets` returns well over 100 perps and `mids` over 1,000 markets; cap to top 15-20 by the relevant sort unless the user asks for the full list.
7. **Thin markets show extreme funding.** An APR in the hundreds or thousands of percent usually means a small coin, one abnormal hour, or an illiquid venue. Check `funding-history`, open interest, and volume before calling it an opportunity.

---

## Error Reference

| Error | Cause | Fix |
|---|---|---|
| `hyperliquid info 429` | Rate limited | Wait a few seconds, then retry |
| `hyperliquid info 5xx` | API trouble | Retry once after a wait |
| `No perp market for coin "X"` | Wrong or unlisted symbol, or a builder-dex perp | Try `xyz:X`, or search with `node scripts/hyperliquid.mjs mids --coin X` |
| `No spot pair "X"` | Pair not listed under that name | `node scripts/hyperliquid.mjs spot-markets --pair <BASE>` |
| `Unknown perp dex "X"` | Wrong prefix | The message lists the valid ones |

---

## Reference Files

- `scripts/hyperliquid.mjs` — Standalone zero-dependency Node.js CLI
- `references/commands.md` — Every command with all flags, output schemas, and analyst workflows (funding carry, basis/arb, spot snapshot)
