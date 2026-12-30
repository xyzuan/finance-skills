#!/usr/bin/env node
/**
 * Standalone, zero-dependency read-only CLI for Hyperliquid's public info API.
 *
 * Calls only `POST https://api.hyperliquid.xyz/info` (public market data).
 * No API key, no wallet, no login, and no write/exchange endpoints.
 *
 * Usage:
 *   node scripts/hyperliquid.mjs <command> [options]
 *
 * Commands:
 *   markets | spot-markets | mids | book | candles | funding-history | funding-compare
 */

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const INFO_URL = 'https://api.hyperliquid.xyz/info';

export const INTERVAL_MS = {
  '1m': 60_000,
  '3m': 180_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '2h': 7_200_000,
  '4h': 14_400_000,
  '8h': 28_800_000,
  '12h': 43_200_000,
  '1d': 86_400_000,
  '3d': 259_200_000,
  '1w': 604_800_000,
  '1M': 2_592_000_000,
};

const HOUR_MS = 3_600_000;
const FUNDING_PAGE_SIZE = 500;
const VENUE_KEYS = { HlPerp: 'hl', BinPerp: 'binance', BybitPerp: 'bybit' };
const FORMATS = ['json', 'jsonl', 'md', 'csv', 'table'];

const MARKET_SORTS = [
  'dayNtlVlm', 'change24hPct', 'fundingAprPct', 'fundingHrPct',
  'openInterest', 'oiNotional', 'markPx', 'coin',
];
const SPOT_SORTS = ['dayNtlVlm', 'change24hPct', 'marketCap', 'markPx', 'pair'];
const COMPARE_SORTS = [
  'hlVsBinancePct', 'hlVsBybitPct', 'hlAprPct', 'binanceAprPct', 'bybitAprPct', 'coin',
];

export const COMMAND_COLUMNS = {
  markets: [
    'coin', 'markPx', 'midPx', 'oraclePx', 'change24hPct',
    'fundingHrPct', 'fundingAprPct', 'openInterest', 'oiNotional',
    'dayNtlVlm', 'premiumPct', 'maxLeverage',
  ],
  'spot-markets': [
    'pair', 'coin', 'base', 'markPx', 'midPx', 'change24hPct',
    'dayNtlVlm', 'circulatingSupply', 'marketCap', 'canonical',
  ],
  mids: ['coin', 'mid'],
  book: ['side', 'level', 'px', 'sz', 'orders'],
  candles: ['time', 'open', 'high', 'low', 'close', 'volume', 'trades'],
  'funding-history': ['coin', 'fundingRatePct', 'fundingAprPct', 'premiumPct', 'time'],
  'funding-compare': [
    'coin', 'hlAprPct', 'binanceAprPct', 'bybitAprPct',
    'hlVsBinancePct', 'hlVsBybitPct', 'nextHlFunding',
  ],
};

// --- Numeric & time helpers ---

export function num(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function pctChange(now, prev) {
  const a = num(now);
  const b = num(prev);
  if (a == null || b == null || b === 0) return null;
  return ((a - b) / b) * 100;
}

export function fundingToApr(rate, intervalHours = 1) {
  const r = num(rate);
  const h = num(intervalHours) || 1;
  return r == null ? null : (r / h) * 24 * 365 * 100;
}

export function isoTime(ms) {
  const n = num(ms);
  if (n == null) return null;
  return new Date(n).toISOString();
}

// --- HTTP helper (read-only /info endpoint only) ---

export async function infoFetch(body, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`hyperliquid info ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

// --- Symbol resolution helpers ---

export function dexOf(input) {
  const s = String(input ?? '').trim();
  return s.includes(':') ? s.split(':', 1)[0].toLowerCase() : '';
}

export function matchPerp(universe, input) {
  const want = String(input).trim().toUpperCase();
  return (universe ?? []).find((u) => u.name.toUpperCase() === want)?.name ?? null;
}

export function matchSpotPair(spotMeta, input) {
  const want = String(input).trim().toUpperCase();
  const names = new Map((spotMeta?.tokens ?? []).map((t) => [t.index, t.name]));
  const hit = (spotMeta?.universe ?? []).find(
    (u) => u.name.toUpperCase() === want
      || (u.tokens ?? []).map((i) => names.get(i)).join('/').toUpperCase() === want,
  );
  return hit?.name ?? null;
}

export async function assertDex(dex, fetchImpl = globalThis.fetch) {
  const names = ((await infoFetch({ type: 'perpDexs' }, fetchImpl)) ?? [])
    .filter(Boolean)
    .map((d) => d.name);
  if (!names.includes(dex)) {
    throw new Error(`Unknown perp dex "${dex}". Builder dexes: ${names.join(', ')}`);
  }
}

export async function resolveCoin(input, fetchImpl = globalThis.fetch) {
  const s = String(input ?? '').trim();
  if (!s) throw new Error('Missing required --coin value.');
  if (/^[@#]/.test(s)) return s;
  if (s.includes('/')) {
    const key = matchSpotPair(await infoFetch({ type: 'spotMeta' }, fetchImpl), s);
    if (!key) throw new Error(`No spot pair "${s}". List pairs with: node scripts/hyperliquid.mjs spot-markets`);
    return key;
  }
  const dex = dexOf(s);
  if (dex) await assertDex(dex, fetchImpl);
  const meta = await infoFetch(dex ? { type: 'meta', dex } : { type: 'meta' }, fetchImpl);
  const key = matchPerp(meta.universe, s);
  if (!key) {
    throw new Error(`No perp market for coin "${s}"${dex ? ` on dex "${dex}"` : ''} — check the symbol.`);
  }
  return key;
}

// --- Normalizers ---

export function normalizePerpMarkets(meta, ctxs) {
  const universe = meta?.universe ?? [];
  return universe.map((u, i) => {
    const c = ctxs?.[i] ?? {};
    const markPx = num(c.markPx);
    const funding = num(c.funding);
    const oi = num(c.openInterest);
    const premium = num(c.premium);
    return {
      coin: u.name,
      markPx,
      midPx: num(c.midPx),
      oraclePx: num(c.oraclePx),
      prevDayPx: num(c.prevDayPx),
      change24hPct: pctChange(c.markPx, c.prevDayPx),
      fundingHrPct: funding == null ? null : funding * 100,
      fundingAprPct: fundingToApr(c.funding, 1),
      openInterest: oi,
      oiNotional: oi != null && markPx != null ? oi * markPx : null,
      dayNtlVlm: num(c.dayNtlVlm),
      premiumPct: premium == null ? null : premium * 100,
      maxLeverage: u.maxLeverage ?? null,
      delisted: u.isDelisted === true,
    };
  });
}

export function normalizeSpotMarkets(spotMeta, ctxs) {
  const universe = spotMeta?.universe ?? [];
  const tokens = spotMeta?.tokens ?? [];
  const tokenName = (idx) => tokens.find((t) => t.index === idx)?.name ?? `#${idx}`;
  const ctxByCoin = new Map((ctxs ?? []).map((c) => [c.coin, c]));
  return universe.map((u) => {
    const c = ctxByCoin.get(u.name) ?? {};
    const markPx = num(c.markPx);
    const supply = num(c.circulatingSupply);
    return {
      pair: Array.isArray(u.tokens) ? `${tokenName(u.tokens[0])}/${tokenName(u.tokens[1])}` : u.name,
      coin: u.name,
      base: Array.isArray(u.tokens) ? tokenName(u.tokens[0]) : null,
      markPx,
      midPx: num(c.midPx),
      prevDayPx: num(c.prevDayPx),
      change24hPct: pctChange(c.markPx, c.prevDayPx),
      dayNtlVlm: num(c.dayNtlVlm),
      circulatingSupply: supply,
      marketCap: markPx != null && supply != null ? markPx * supply : null,
      canonical: u.isCanonical === true,
    };
  });
}

export function resolveMids(allMids, spotMeta, coinFilter) {
  const tokens = spotMeta?.tokens ?? [];
  const tokenName = (idx) => tokens.find((t) => t.index === idx)?.name ?? `#${idx}`;
  const nameByKey = new Map();
  for (const u of spotMeta?.universe ?? []) {
    if (Array.isArray(u.tokens) && u.tokens.length === 2) {
      nameByKey.set(`@${u.index}`, `${tokenName(u.tokens[0])}/${tokenName(u.tokens[1])}`);
    }
  }
  const filter = coinFilter ? String(coinFilter).toUpperCase() : null;
  const rows = [];
  for (const [key, px] of Object.entries(allMids ?? {})) {
    const coin = nameByKey.get(key) ?? key;
    if (filter && !coin.toUpperCase().includes(filter)) continue;
    rows.push({ coin, mid: num(px) });
  }
  return rows;
}

export function normalizeBook(payload, depth) {
  const levels = payload?.levels ?? [[], []];
  const d = Number.isFinite(Number(depth)) && Number(depth) > 0 ? Math.min(Number(depth), 20) : 10;
  const mk = (side) => (lvl, i) => ({
    side,
    level: i + 1,
    px: num(lvl.px),
    sz: num(lvl.sz),
    orders: lvl.n ?? null,
  });
  const bids = (levels[0] ?? []).slice(0, d).map(mk('bid'));
  const asks = (levels[1] ?? []).slice(0, d).map(mk('ask'));
  return [...bids, ...asks];
}

export function bookSpread(payload) {
  const levels = payload?.levels ?? [[], []];
  const bestBid = num(levels[0]?.[0]?.px);
  const bestAsk = num(levels[1]?.[0]?.px);
  if (bestBid == null || bestAsk == null) {
    return { bestBid, bestAsk, mid: null, spread: null, spreadBps: null };
  }
  const mid = (bestBid + bestAsk) / 2;
  const spread = bestAsk - bestBid;
  return { bestBid, bestAsk, mid, spread, spreadBps: mid ? (spread / mid) * 10000 : null };
}

export function normalizeCandles(rows) {
  return (rows ?? []).map((c) => ({
    time: isoTime(c.t),
    open: num(c.o),
    high: num(c.h),
    low: num(c.l),
    close: num(c.c),
    volume: num(c.v),
    trades: c.n ?? null,
  }));
}

export function normalizeFundingHistory(rows) {
  return (rows ?? []).map((r) => {
    const rate = num(r.fundingRate);
    const premium = num(r.premium);
    return {
      coin: r.coin,
      fundingRatePct: rate == null ? null : rate * 100,
      fundingAprPct: fundingToApr(r.fundingRate, 1),
      premiumPct: premium == null ? null : premium * 100,
      time: isoTime(r.time),
    };
  });
}

export function nextFundingAfter(ms, intervalHours, now) {
  const t = num(ms);
  if (t == null || t > now) return t;
  const step = (num(intervalHours) || 1) * HOUR_MS;
  return t + (Math.floor((now - t) / step) + 1) * step;
}

export function normalizePredictedFundings(data, coinFilter, now = Date.now()) {
  const filter = coinFilter ? String(coinFilter).toUpperCase() : null;
  const rows = [];
  for (const entry of data ?? []) {
    const coin = entry?.[0];
    if (filter && String(coin).toUpperCase() !== filter) continue;
    const apr = {};
    let nextHl = null;
    for (const [vName, v] of entry?.[1] ?? []) {
      const key = VENUE_KEYS[vName];
      if (!key || v?.fundingIntervalHours == null) continue;
      apr[key] = fundingToApr(v.fundingRate, v.fundingIntervalHours);
      if (key === 'hl') nextHl = nextFundingAfter(v.nextFundingTime, v.fundingIntervalHours, now);
    }
    const hl = apr.hl ?? null;
    rows.push({
      coin,
      hlAprPct: hl,
      binanceAprPct: apr.binance ?? null,
      bybitAprPct: apr.bybit ?? null,
      hlVsBinancePct: hl != null && apr.binance != null ? hl - apr.binance : null,
      hlVsBybitPct: hl != null && apr.bybit != null ? hl - apr.bybit : null,
      nextHlFunding: isoTime(nextHl),
    });
  }
  return rows;
}

// --- Command handlers ---

function parsePositiveInt(val, name) {
  if (val == null) return undefined;
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid --${name} "${val}": must be a positive integer.`);
  }
  return n;
}

export async function runCommand(command, args = {}, opts = {}) {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const now = opts.now ?? Date.now();

  switch (command) {
    case 'markets': {
      const sortKey = args.sort ?? 'dayNtlVlm';
      if (!MARKET_SORTS.includes(sortKey)) {
        throw new Error(`Unsupported --sort "${sortKey}". One of: ${MARKET_SORTS.join(', ')}`);
      }
      const dex = args.dex ? String(args.dex).toLowerCase().trim() : dexOf(args.coin);
      if (dex) await assertDex(dex, fetchImpl);
      const [meta, ctxs] = await infoFetch(
        dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' },
        fetchImpl,
      );
      let rows = normalizePerpMarkets(meta, ctxs);
      if (!args['include-delisted']) rows = rows.filter((r) => !r.delisted);
      if (args.coin) {
        const name = String(args.coin).trim();
        const c = (dex && !name.includes(':') ? `${dex}:${name}` : name).toUpperCase();
        rows = rows.filter((r) => r.coin.toUpperCase() === c);
        if (rows.length === 0) throw new Error(`No perp market for coin "${args.coin}" — check the symbol.`);
      }
      if (sortKey === 'coin') {
        rows.sort((a, b) => String(a.coin).localeCompare(String(b.coin)));
      } else {
        rows.sort((a, b) => (b[sortKey] ?? -Infinity) - (a[sortKey] ?? -Infinity));
      }
      const limit = parsePositiveInt(args.limit, 'limit');
      if (limit) rows = rows.slice(0, limit);
      return rows.map(({ delisted, prevDayPx, ...rest }) => rest);
    }

    case 'spot-markets': {
      const sortKey = args.sort ?? 'dayNtlVlm';
      if (!SPOT_SORTS.includes(sortKey)) {
        throw new Error(`Unsupported --sort "${sortKey}". One of: ${SPOT_SORTS.join(', ')}`);
      }
      const [meta, ctxs] = await infoFetch({ type: 'spotMetaAndAssetCtxs' }, fetchImpl);
      let rows = normalizeSpotMarkets(meta, ctxs);
      if (args['canonical-only']) rows = rows.filter((r) => r.canonical);
      if (args.pair) {
        const q = String(args.pair).toUpperCase().trim();
        rows = rows.filter((r) => [r.pair, r.base, r.coin].some((v) => String(v).toUpperCase() === q));
        if (rows.length === 0) throw new Error(`No spot pair matching "${args.pair}".`);
      }
      if (sortKey === 'pair') {
        rows.sort((a, b) => String(a.pair).localeCompare(String(b.pair)));
      } else {
        rows.sort((a, b) => (b[sortKey] ?? -Infinity) - (a[sortKey] ?? -Infinity));
      }
      const limit = parsePositiveInt(args.limit, 'limit');
      if (limit) rows = rows.slice(0, limit);
      return rows.map(({ prevDayPx, ...rest }) => rest);
    }

    case 'mids': {
      const [allMids, spotMeta] = await Promise.all([
        infoFetch({ type: 'allMids' }, fetchImpl),
        infoFetch({ type: 'spotMeta' }, fetchImpl),
      ]);
      let rows = resolveMids(allMids, spotMeta, args.coin);
      if (args.coin && rows.length === 0) {
        throw new Error(`No market matching "${args.coin}".`);
      }
      rows.sort((a, b) => String(a.coin).localeCompare(String(b.coin)));
      const limit = parsePositiveInt(args.limit, 'limit');
      if (limit) rows = rows.slice(0, limit);
      return rows;
    }

    case 'book': {
      if (!args.coin) throw new Error('Missing required flag: --coin');
      const coin = await resolveCoin(args.coin, fetchImpl);
      const depth = args.depth != null ? parsePositiveInt(args.depth, 'depth') : 10;
      if (depth > 20) throw new Error(`Invalid --depth "${depth}": must be between 1 and 20.`);
      const body = { type: 'l2Book', coin };
      if (args['n-sig-figs'] != null) {
        const nSigFigs = parsePositiveInt(args['n-sig-figs'], 'n-sig-figs');
        if (nSigFigs < 2 || nSigFigs > 5) {
          throw new Error(`Invalid --n-sig-figs "${nSigFigs}": must be between 2 and 5.`);
        }
        body.nSigFigs = nSigFigs;
      }
      const payload = await infoFetch(body, fetchImpl);
      const rows = normalizeBook(payload, depth);
      if (rows.length === 0) {
        throw new Error(`No order book returned for "${coin}" — check the coin/pair symbol.`);
      }
      return rows;
    }

    case 'candles': {
      if (!args.coin) throw new Error('Missing required flag: --coin');
      const coin = await resolveCoin(args.coin, fetchImpl);
      const interval = String(args.interval ?? '1h');
      const stepMs = INTERVAL_MS[interval];
      if (!stepMs) {
        throw new Error(`Unsupported --interval "${interval}". One of: ${Object.keys(INTERVAL_MS).join(', ')}`);
      }
      const rawLimit = args.limit != null ? parsePositiveInt(args.limit, 'limit') : 100;
      const limit = Math.min(rawLimit, 5000);
      const endTime = now;
      const startTime = endTime - stepMs * limit;
      const rows = await infoFetch(
        { type: 'candleSnapshot', req: { coin, interval, startTime, endTime } },
        fetchImpl,
      );
      const out = normalizeCandles(rows);
      if (out.length === 0) {
        throw new Error(`No candles returned for "${coin}" @ ${interval} — check the coin/pair symbol.`);
      }
      return out.slice(-limit);
    }

    case 'funding-history': {
      if (!args.coin) throw new Error('Missing required flag: --coin');
      const coin = await resolveCoin(args.coin, fetchImpl);
      if (/^[@#]|\//.test(coin)) {
        throw new Error('Funding exists only for perps, not spot pairs or outcome markets.');
      }
      const hours = args.hours != null ? parsePositiveInt(args.hours, 'hours') : 24;
      let startTime = now - hours * HOUR_MS;
      const rows = [];
      for (;;) {
        const page = await infoFetch({ type: 'fundingHistory', coin, startTime }, fetchImpl);
        rows.push(...(page ?? []));
        if (!page || page.length < FUNDING_PAGE_SIZE) break;
        startTime = page[page.length - 1].time + 1;
      }
      let out = normalizeFundingHistory(rows);
      out.sort((a, b) => String(b.time).localeCompare(String(a.time)));
      const limit = parsePositiveInt(args.limit, 'limit');
      if (limit) out = out.slice(0, limit);
      return out;
    }

    case 'funding-compare': {
      const sortKey = args.sort ?? 'hlVsBinancePct';
      if (!COMPARE_SORTS.includes(sortKey)) {
        throw new Error(`Unsupported --sort "${sortKey}". One of: ${COMPARE_SORTS.join(', ')}`);
      }
      const [data, meta] = await Promise.all([
        infoFetch({ type: 'predictedFundings' }, fetchImpl),
        infoFetch({ type: 'meta' }, fetchImpl),
      ]);
      const delisted = new Set((meta?.universe ?? []).filter((u) => u.isDelisted).map((u) => u.name));
      let rows = normalizePredictedFundings(data, args.coin, now).filter((r) => !delisted.has(r.coin));
      if (args.coin && rows.length === 0) {
        throw new Error(`No predicted funding for coin "${args.coin}" (main-dex, non-delisted perps only).`);
      }
      if (sortKey === 'coin') {
        rows.sort((a, b) => String(a.coin).localeCompare(String(b.coin)));
      } else {
        const byMagnitude = sortKey.startsWith('hlVs');
        rows.sort((a, b) => {
          const av = a[sortKey];
          const bv = b[sortKey];
          const ak = av == null ? -Infinity : byMagnitude ? Math.abs(av) : av;
          const bk = bv == null ? -Infinity : byMagnitude ? Math.abs(bv) : bv;
          return bk - ak;
        });
      }
      const limit = parsePositiveInt(args.limit, 'limit');
      if (limit) rows = rows.slice(0, limit);
      return rows;
    }

    default:
      throw new Error(
        `Unknown command "${command}". Available commands: ${Object.keys(COMMAND_COLUMNS).join(', ')}`,
      );
  }
}

// --- CLI argument parser ---

const BOOLEAN_FLAGS = new Set(['include-delisted', 'canonical-only', 'help']);
const VALUE_FLAGS = new Set([
  'coin', 'pair', 'dex', 'sort', 'limit', 'interval', 'depth', 'n-sig-figs', 'hours', 'format',
]);

export function parseArgs(argv) {
  let command = null;
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === '-h' || tok === '--help') {
      flags.help = true;
      continue;
    }
    if (tok === '-f') {
      if (i + 1 >= argv.length) throw new Error('Missing value for -f');
      flags.format = argv[++i];
      continue;
    }
    if (tok.startsWith('-f=')) {
      flags.format = tok.slice(3);
      continue;
    }
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      const name = eq === -1 ? tok.slice(2) : tok.slice(2, eq);
      if (BOOLEAN_FLAGS.has(name)) {
        flags[name] = eq === -1 ? true : tok.slice(eq + 1) !== 'false';
      } else if (VALUE_FLAGS.has(name)) {
        if (eq !== -1) {
          flags[name] = tok.slice(eq + 1);
        } else {
          if (i + 1 >= argv.length) throw new Error(`Missing value for --${name}`);
          flags[name] = argv[++i];
        }
      } else {
        throw new Error(`Unknown flag "--${name}"`);
      }
      continue;
    }
    if (!command) {
      command = tok;
    } else {
      throw new Error(`Unexpected positional argument "${tok}"`);
    }
  }
  const format = String(flags.format ?? 'json').toLowerCase();
  if (!FORMATS.includes(format)) {
    throw new Error(`Unsupported format "${format}". One of: ${FORMATS.join(', ')}`);
  }
  flags.format = format;
  return { command, flags };
}

// --- Output formatters ---

function formatCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') {
    return Number.isInteger(v) ? String(v) : Number(v.toPrecision(8)).toString();
  }
  return String(v);
}

function escapeCsv(s) {
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function formatOutput(rows, columns, format = 'json') {
  if (format === 'json') {
    return JSON.stringify({ ok: true, data: rows }, null, 2);
  }
  if (format === 'jsonl') {
    return rows.map((r) => JSON.stringify(r)).join('\n');
  }
  if (format === 'csv') {
    const header = columns.map(escapeCsv).join(',');
    const body = rows.map((r) => columns.map((c) => escapeCsv(formatCell(r[c]))).join(','));
    return [header, ...body].join('\n');
  }
  if (format === 'md') {
    const header = `| ${columns.join(' | ')} |`;
    const sep = `| ${columns.map(() => '---').join(' | ')} |`;
    const body = rows.map(
      (r) => `| ${columns.map((c) => formatCell(r[c]).replaceAll('|', '\\|')).join(' | ')} |`,
    );
    return [header, sep, ...body].join('\n');
  }
  if (format === 'table') {
    const grid = [columns, ...rows.map((r) => columns.map((c) => formatCell(r[c])))];
    const widths = columns.map((_, idx) => Math.max(...grid.map((row) => row[idx].length)));
    const padRow = (row) => row.map((cell, idx) => cell.padEnd(widths[idx])).join('  ').trimEnd();
    const sep = widths.map((w) => '-'.repeat(w)).join('  ');
    return [padRow(grid[0]), sep, ...grid.slice(1).map(padRow)].join('\n');
  }
  throw new Error(`Unsupported format "${format}"`);
}

function usageText() {
  return [
    'Usage: node scripts/hyperliquid.mjs <command> [options]',
    '',
    'Read-only Hyperliquid market-data CLI (public POST https://api.hyperliquid.xyz/info).',
    '',
    'Commands:',
    '  markets           Perp markets (--coin, --dex, --sort, --limit, --include-delisted)',
    '  spot-markets      Spot pairs (--pair, --sort, --limit, --canonical-only)',
    '  mids              All mid prices (--coin <substring>, --limit)',
    '  book              L2 order book (--coin <required>, --depth 1-20, --n-sig-figs 2-5)',
    '  candles           OHLCV candles (--coin <required>, --interval 1h, --limit 100)',
    '  funding-history   Historical hourly funding (--coin <required>, --hours 24, --limit)',
    '  funding-compare   Cross-venue predicted funding (--coin, --sort, --limit)',
    '',
    'Global options:',
    '  -f, --format <json|jsonl|md|csv|table>   Output format (default: json)',
    '  -h, --help                               Show this help',
  ].join('\n');
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !command) {
    console.log(usageText());
    process.exit(flags.help ? 0 : 1);
  }
  const rows = await runCommand(command, flags);
  const columns = COMMAND_COLUMNS[command];
  console.log(formatOutput(rows, columns, flags.format));
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
