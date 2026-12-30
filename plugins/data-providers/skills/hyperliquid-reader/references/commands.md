# Hyperliquid Reader — Command Reference

Contents: [markets](#markets--perpetual-markets-table) · [spot-markets](#spot-markets--spot-pairs-table) · [mids](#mids--all-mid-prices) · [book](#book--l2-order-book-snapshot) · [candles](#candles--ohlcv-history) · [funding-history](#funding-history--historical-funding-for-a-coin) · [funding-compare](#funding-compare--cross-venue-funding-arb-screen) · [Analyst workflows](#analyst-workflows)

All commands are read-only, need no auth, run via `node scripts/hyperliquid.mjs <command> [options]`, and accept `-f json|jsonl|md|csv|table`. Default format is JSON with rows under `data` (`{"ok":true,"data":[...]}`).

> Symbols (case-insensitive): main-dex perps `BTC`, `kPEPE`; builder-dex perps `xyz:NVDA`; spot pairs `HYPE/USDC`.

---

## Market data

### `markets` — perpetual markets table

`metaAndAssetCtxs` → one row per perp.

| Flag | Default | Notes |
|---|---|---|
| `--coin` | (all) | Filter to one coin (exact). A prefix such as `xyz:NVDA` selects the dex |
| `--dex` | main dex | Builder-deployed (HIP-3) dex. `xyz` has the most active stock, index, and commodity perps; an unknown name lists the valid ones |
| `--sort` | `dayNtlVlm` | One of `dayNtlVlm`, `change24hPct`, `fundingAprPct`, `fundingHrPct`, `openInterest`, `oiNotional`, `markPx`, `coin` (desc; `coin` asc). `null` sorts last |
| `--limit` | (all) | Max rows after sort |
| `--include-delisted` | `false` | Include delisted markets |

Columns: `coin`, `markPx`, `midPx`, `oraclePx`, `change24hPct`, `fundingHrPct`, `fundingAprPct`, `openInterest`, `oiNotional`, `dayNtlVlm`, `premiumPct`, `maxLeverage`.

- `fundingHrPct` — raw hourly funding rate as a percent.
- `fundingAprPct` — `hourly × 24 × 365` (annualized).
- `openInterest` — in coins; `oiNotional` — `openInterest × markPx` (USD).
- `premiumPct` — perp premium/discount vs oracle (mark-implied).

```bash
node scripts/hyperliquid.mjs markets --sort dayNtlVlm --limit 15
node scripts/hyperliquid.mjs markets --coin HYPE -f json
node scripts/hyperliquid.mjs markets --sort fundingAprPct --limit 20   # highest positive funding
node scripts/hyperliquid.mjs markets --dex xyz --limit 20              # stock/index/commodity perps
node scripts/hyperliquid.mjs markets --coin xyz:NVDA
```

### `spot-markets` — spot pairs table

`spotMetaAndAssetCtxs` → one row per spot pair.

| Flag | Default | Notes |
|---|---|---|
| `--pair` | (all) | Filter by pair or base token, exact (e.g. `HYPE` or `HYPE/USDC`) |
| `--sort` | `dayNtlVlm` | One of `dayNtlVlm`, `change24hPct`, `marketCap`, `markPx`, `pair` |
| `--limit` | (all) | Max rows after sort |
| `--canonical-only` | `false` | Only pairs the API flags canonical, which is just `PURR/USDC` (December 2026); not useful for screening |

Columns: `pair`, `coin` (raw API key, e.g. `@107`), `base`, `markPx`, `midPx`, `change24hPct`, `dayNtlVlm`, `circulatingSupply`, `marketCap`, `canonical`.

```bash
node scripts/hyperliquid.mjs spot-markets --limit 20
node scripts/hyperliquid.mjs spot-markets --pair HYPE   # every quote currency
```

`marketCap` is mark × the API's circulating supply. For bridged tokens (`UBTC`, `UETH`, `KHYPE`) that supply is nominal, so the figure is wrong.

### `mids` — all mid prices

`allMids` (+ `spotMeta` to resolve names) → `coin`, `mid` for every main-dex perp, spot pair, and outcome market.

| Flag | Default | Notes |
|---|---|---|
| `--coin` | (all) | Case-insensitive **substring** filter |
| `--limit` | (all) | Max rows after sort |

Spot keys (`@<index>`) resolve to `BASE/QUOTE`. Keys such as `#1149210` are sides of outcome (prediction) markets, priced 0 to 1. Builder-dex perps are not included; use `markets --dex`.

```bash
node scripts/hyperliquid.mjs mids --coin BTC      # BTC, plus any pair containing "BTC"
node scripts/hyperliquid.mjs mids -f json | jq '.data[] | select(.coin=="ETH")'
```

### `book` — L2 order book snapshot

`l2Book` → up to `--depth` levels per side, bids first then asks.

| Flag | Default | Notes |
|---|---|---|
| `--coin` | (required) | Perp, builder-dex perp, or spot pair |
| `--depth` | `10` | Levels per side (1-20) |
| `--n-sig-figs` | (full) | Price aggregation, 2-5 |

Columns: `side` (`bid`/`ask`), `level`, `px`, `sz`, `orders`.

Spread = best ask − best bid; mid = their average. Top-of-book is `level: 1` on each side.

```bash
node scripts/hyperliquid.mjs book --coin ETH --depth 5
node scripts/hyperliquid.mjs book --coin BTC --n-sig-figs 3 -f json
```

### `candles` — OHLCV history

`candleSnapshot` → most recent `--limit` candles of `--interval`.

| Flag | Default | Notes |
|---|---|---|
| `--coin` | (required) | Perp, builder-dex perp, or spot pair |
| `--interval` | `1h` | `1m 3m 5m 15m 30m 1h 2h 4h 8h 12h 1d 3d 1w 1M` |
| `--limit` | `100` | Number of candles (max 5000) |

Columns: `time` (ISO, candle open), `open`, `high`, `low`, `close`, `volume`, `trades`.

`1w` candles open on Thursday and `1M` candles are fixed 30-day blocks (both UTC), not calendar weeks or months. For a calendar month, use `1d` candles and aggregate them.

```bash
node scripts/hyperliquid.mjs candles --coin BTC --interval 4h --limit 60
node scripts/hyperliquid.mjs candles --coin SOL --interval 1d --limit 30 -f csv
```

### `funding-history` — historical funding for a coin

`fundingHistory` → hourly prints within the lookback window, newest first.

| Flag | Default | Notes |
|---|---|---|
| `--coin` | (required) | Perp (e.g. `BTC`, `xyz:NVDA`) |
| `--hours` | `24` | Lookback window in hours |
| `--limit` | (all) | Cap to most recent N |

Columns: `coin`, `fundingRatePct`, `fundingAprPct`, `premiumPct`, `time`.

```bash
node scripts/hyperliquid.mjs funding-history --coin BTC --hours 72
node scripts/hyperliquid.mjs funding-history --coin ETH --hours 168 --limit 24 -f json
```

### `funding-compare` — cross-venue funding (arb screen)

`predictedFundings` → per coin, each venue's predicted funding annualized to APR, plus HL-vs-venue spreads. Main-dex perps only; delisted ones are omitted.

| Flag | Default | Notes |
|---|---|---|
| `--coin` | (all) | Filter to one coin (exact) |
| `--sort` | `hlVsBinancePct` | `hlVsBinancePct`, `hlVsBybitPct` (by absolute spread), or `hlAprPct`, `binanceAprPct`, `bybitAprPct`, `coin` (signed) |
| `--limit` | (all) | Max rows after sort |

Columns: `coin`, `hlAprPct`, `binanceAprPct`, `bybitAprPct`, `hlVsBinancePct`, `hlVsBybitPct`, `nextHlFunding`.

Each venue is annualized with its own interval (HL hourly; Binance and Bybit 1h, 4h, or 8h depending on the coin). `hlVsBinancePct = hlAprPct − binanceAprPct`; positive ⇒ HL longs pay more. Default sort surfaces the widest dislocations first. Treat as a screen — a real arb also pays exchange and transfer frictions.

```bash
node scripts/hyperliquid.mjs funding-compare --limit 20            # widest HL/Binance gaps
node scripts/hyperliquid.mjs funding-compare --coin BTC -f json
node scripts/hyperliquid.mjs funding-compare --sort hlAprPct --limit 15   # highest HL carry
```

---

## Analyst workflows

### Funding carry scan
1. `node scripts/hyperliquid.mjs markets --sort fundingAprPct -f json` — sorted high to low, so the first rows have the highest funding and the last rows the most negative.
2. `node scripts/hyperliquid.mjs funding-history --coin <X> --hours 168` — confirm the rate is persistent, not a one-hour spike.
3. `node scripts/hyperliquid.mjs markets --coin <X>` — check open interest and premium to size whether the carry is tradeable.

### Cross-venue funding arbitrage
1. `node scripts/hyperliquid.mjs funding-compare --limit 25` — widest HL-vs-Binance/Bybit dislocations.
2. For a candidate `<X>`: `node scripts/hyperliquid.mjs funding-compare --coin <X>` for all three venues' APRs and the next HL funding time.
3. `node scripts/hyperliquid.mjs book --coin <X>` and `node scripts/hyperliquid.mjs markets --coin <X>` — verify depth and OI can support the size before treating the spread as real (it's annualized and ignores frictions).

### Basis / premium check
1. `node scripts/hyperliquid.mjs markets --coin <X>` — `premiumPct` shows perp rich/cheap vs oracle; `markPx` vs `oraclePx` is the absolute basis.
2. `node scripts/hyperliquid.mjs candles --coin <X> --interval 1h` — recent price action around the basis.

### Spot token snapshot
1. `node scripts/hyperliquid.mjs spot-markets --limit 20` — most active pairs by 24h volume.
2. `node scripts/hyperliquid.mjs spot-markets --pair <BASE>` — price, 24h change, and volume for one token, per quote currency.
3. `node scripts/hyperliquid.mjs book --coin <BASE>/USDC` — liquidity at top of book.
