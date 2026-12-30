---
name: options-payoff
description: >
  Render an interactive options payoff chart — expiry P&L plus Black-Scholes theoretical
  value — with sliders for strikes, premium, IV, DTE, and spot. Use this skill whenever
  the user describes or shares an options position or strategy and wants to see how it
  makes or loses money: vertical, calendar, diagonal, or ratio spreads, butterflies,
  condors and iron condors, straddles, strangles, covered calls, protective or naked
  puts, or any multi-leg structure. This includes pasted strikes, premiums, and
  expiries, requests like "show me the payoff" or "draw the P&L curve", and broker
  screenshots (IBKR, TastyTrade, Robinhood). Use it even when details are partial —
  defaults fill the gaps.
---

# Options Payoff Curve Skill

Produces an interactive chart with the P&L at expiry (dashed gray), the Black-Scholes P&L now (solid blue), sliders for every input, and live max profit, max loss, breakeven, and P&L at spot. The math and controls are already written and tested in `assets/payoff-widget.html`; the work is mapping the position onto its `P` object correctly.

---

## Step 1: Extract the Position

| Field | Where to find it | Default if missing |
|---|---|---|
| Underlying | Ticker symbol | SPX |
| Legs | Leg table or description: call/put, long/short, ratio, strike, expiry | Nearest listed-looking strikes to spot |
| Entry price | Net filled or average price per share | `null`: the widget uses the model value at current spot, so P&L now starts at 0. Say it is an estimate |
| Quantity | Position size | 1 |
| Multiplier | Contract spec | 100 (US equity options and SPX) |
| Expiry | Date in title, converted to days from today | 30 DTE |
| Spot | Current underlying price shown | Live quote; middle strike only if no quote is available |
| IV | Greeks panel | Solve it from the option's current price with `impliedVol()` in the widget's engine; else 20% for an index, and say it is assumed |
| Risk-free rate | — | Live 13-week T-bill (`^IRX`) from yfinance; else 4.3% (T-bill yield on 2026-12-24) |

**Spot for screenshots**: broker screenshots often omit the underlying's price or show it far from the strikes, so don't read it off the strike labels. Use the price shown, else fetch a live quote via `uv run --with yfinance` (below for SPX/T-bill, or substitute the ticker). If you fall back to the middle strike, tell the user.

**Fetch current SPX spot and 13-week T-bill yield (last close or live):**

```bash
uv run --with yfinance python3 -c "import yfinance as yf
for name, sym in (('SPX', '^GSPC'), ('13-week T-bill %', '^IRX')):
    h = yf.Ticker(sym).history(period='5d')['Close'].dropna()
    print(name, round(float(h.iloc[-1]), 2), h.index[-1].date())"
```

If `uv` or network access is unavailable, fall back to the user's spot (or middle strike, noted) and 4.3% risk-free rate.

---

## Step 2: Map the Legs

Express every strategy as a list of legs; there is no separate formula per strategy. Read `references/strategies.md` for the leg table, sign conventions, and the checks that catch a wrong mapping.

---

## Step 3: Fill In and Render the Widget

Copy `assets/payoff-widget.html` and change only the `P` object:

```js
const P = {
  spot: 100, rate: 4.3, mult: 100, qty: 1,
  entry: 5.10,                    // per share: debit positive, credit negative, null = model value
  stock: 0, basis: 0,             // stock: 1 = long 100 shares per contract, -1 = short
  strikes: [95, 105],
  expiries: [{ dte: 30, iv: 20 }],   // nearest first; one entry per expiry
  legs: [
    { type: 'call', qty: 1, k: 0, e: 0 },    // k and e index into strikes and expiries
    { type: 'call', qty: -1, k: 1, e: 0 }
  ]
};
```

- **Inline visual hosts (Orca native chat visuals, or other hosts with an HTML visual renderer)**: follow the host's inline visual instructions and pass a complete HTML document containing `assets/payoff-widget.html` with the filled-in `P` object (wrapping the fragment in `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>...</body></html>`).
- **Claude `visualize:show_widget`**: call `visualize:read_me` with modules `["chart", "interactive"]` first, then pass the fragment contents directly as `widget_code`.
- **Standalone HTML fallback**: write the wrapped HTML document to a `.html` file in the workspace (do not assume a local `file://` preview or GUI browser is available in headless/bot environments), and compute max profit, max loss, breakevens, and P&L at spot directly by running the engine block in `node` so the text summary is always exact. The chart loads Chart.js from cdnjs, so browser rendering requires network access.

Keep the engine block between `ENGINE START` and `ENGINE END` as is. It handles all legs, including T = 0 and later expiries. Slider ranges widen themselves for IV above 80% and DTE above 90.

---

## Step 4: Respond to the User

After rendering, briefly cover:
1. The strategy detected and how each leg was mapped, plus any input that was assumed (spot, IV, entry)
2. Max profit, max loss, and breakevens at the entered settings, as computed by the widget or by running its engine in node, not by hand
3. One useful observation about this position, such as distance from spot to breakeven relative to time left

State the model limits that apply: European exercise, no dividends, and one IV per expiry (no skew), so the "now" curve is approximate for American options, dividend payers, and wide spreads. For a calendar or diagonal, max profit and breakevens depend on the later leg's IV. This is a payoff illustration, not trading advice.

---

## Reference Files

- `assets/payoff-widget.html` — complete widget: Black-Scholes engine, stats, sliders, Chart.js chart
- `references/strategies.md` — leg table for each strategy, sign conventions, max profit/loss checks, edge cases
