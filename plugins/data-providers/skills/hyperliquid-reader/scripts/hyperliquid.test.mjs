import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMAND_COLUMNS,
  bookSpread,
  dexOf,
  formatOutput,
  fundingToApr,
  isoTime,
  matchPerp,
  matchSpotPair,
  nextFundingAfter,
  normalizeBook,
  normalizeCandles,
  normalizeFundingHistory,
  normalizePerpMarkets,
  normalizePredictedFundings,
  normalizeSpotMarkets,
  num,
  parseArgs,
  pctChange,
  resolveMids,
  runCommand,
} from './hyperliquid.mjs';

function mockFetch(routes) {
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    const key = body.dex ? `${body.type}:${body.dex}` : body.type;
    const handler = routes[key];
    if (!handler) {
      return {
        ok: false,
        status: 404,
        text: async () => `unexpected type ${key}`,
      };
    }
    const payload = typeof handler === 'function' ? handler(body) : handler;
    return {
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    };
  };
}

test('numeric, pctChange, fundingToApr, isoTime helpers', () => {
  assert.equal(num('42.5'), 42.5);
  assert.equal(num(null), null);
  assert.equal(num(''), null);
  assert.equal(num('NaN'), null);
  assert.equal(pctChange(110, 100), 10);
  assert.equal(pctChange(100, 0), null);
  assert.ok(Math.abs(fundingToApr('0.0000125', 1) - 10.95) < 1e-9);
  assert.ok(Math.abs(fundingToApr('0.0001', 8) - 10.95) < 1e-9);
  assert.equal(isoTime(0), '1970-01-01T00:00:00.000Z');
  assert.equal(isoTime(null), null);
});

test('symbol matching helpers', () => {
  assert.equal(dexOf('xyz:NVDA'), 'xyz');
  assert.equal(dexOf('BTC'), '');
  assert.equal(matchPerp([{ name: 'BTC' }, { name: 'kPEPE' }], 'kpepe'), 'kPEPE');
  const spotMeta = {
    tokens: [{ index: 0, name: 'USDC' }, { index: 150, name: 'HYPE' }],
    universe: [{ name: '@107', index: 107, tokens: [150, 0] }],
  };
  assert.equal(matchSpotPair(spotMeta, 'hype/usdc'), '@107');
  assert.equal(matchSpotPair(spotMeta, '@107'), '@107');
});

test('normalizePerpMarkets & normalizeSpotMarkets & resolveMids', () => {
  const perps = normalizePerpMarkets(
    { universe: [{ name: 'BTC', maxLeverage: 40 }, { name: 'OLD', isDelisted: true }] },
    [
      { markPx: '100000', midPx: '99999', oraclePx: '99990', prevDayPx: '95000', funding: '0.0000125', openInterest: '100', dayNtlVlm: '5000000', premium: '0.0001' },
      { markPx: '1', prevDayPx: '1' },
    ],
  );
  assert.equal(perps[0].coin, 'BTC');
  assert.equal(perps[0].oiNotional, 10_000_000);
  assert.equal(perps[1].delisted, true);

  const spots = normalizeSpotMarkets(
    {
      tokens: [{ index: 0, name: 'USDC' }, { index: 150, name: 'HYPE' }],
      universe: [{ name: '@107', index: 107, tokens: [150, 0], isCanonical: false }],
    },
    [{ coin: '@107', markPx: '25', midPx: '25.01', prevDayPx: '20', dayNtlVlm: '100000', circulatingSupply: '1000' }],
  );
  assert.equal(spots[0].pair, 'HYPE/USDC');
  assert.equal(spots[0].marketCap, 25000);

  const mids = resolveMids(
    { BTC: '100000', '@107': '25.5', '#100': '0.4' },
    {
      tokens: [{ index: 0, name: 'USDC' }, { index: 150, name: 'HYPE' }],
      universe: [{ name: '@107', index: 107, tokens: [150, 0] }],
    },
    'hype',
  );
  assert.deepEqual(mids, [{ coin: 'HYPE/USDC', mid: 25.5 }]);
});

test('normalizeBook, bookSpread, normalizeCandles, normalizeFundingHistory, normalizePredictedFundings', () => {
  const payload = {
    levels: [
      [{ px: '100', sz: '2', n: 3 }, { px: '99', sz: '5', n: 1 }],
      [{ px: '101', sz: '1', n: 2 }],
    ],
  };
  assert.equal(normalizeBook(payload, 1).length, 2);
  assert.equal(bookSpread(payload).spread, 1);

  const candles = normalizeCandles([{ t: 1_700_000_000_000, o: '10', h: '12', l: '9', c: '11', v: '100', n: 50 }]);
  assert.equal(candles[0].close, 11);
  assert.equal(candles[0].trades, 50);

  const fh = normalizeFundingHistory([{ coin: 'BTC', fundingRate: '0.0000125', premium: '0.0001', time: 1_700_000_000_000 }]);
  assert.ok(Math.abs(fh[0].fundingAprPct - 10.95) < 1e-9);

  const now = 1_700_000_000_000;
  assert.equal(nextFundingAfter(now - 1000, 1, now), now - 1000 + 3_600_000);

  const pred = normalizePredictedFundings(
    [
      ['BTC', [
        ['HlPerp', { fundingRate: '0.00002', fundingIntervalHours: 1, nextFundingTime: now + 60_000 }],
        ['BinPerp', { fundingRate: '0.00008', fundingIntervalHours: 8, nextFundingTime: now + 60_000 }],
        ['BybitPerp', { fundingRate: '0.00004', fundingIntervalHours: 4, nextFundingTime: now + 60_000 }],
      ]],
    ],
    null,
    now,
  );
  assert.equal(pred.length, 1);
  assert.ok(Math.abs(pred[0].hlVsBinancePct - (pred[0].hlAprPct - pred[0].binanceAprPct)) < 1e-9);
});

test('runCommand covers all 7 commands with mocked fetch', async () => {
  const now = 1_700_000_000_000;
  const fetchImpl = mockFetch({
    metaAndAssetCtxs: [
      { universe: [{ name: 'BTC', maxLeverage: 40 }, { name: 'ETH', maxLeverage: 25 }, { name: 'DEAD', isDelisted: true }] },
      [
        { markPx: '100000', midPx: '100000', oraclePx: '99990', prevDayPx: '99000', funding: '0.00001', openInterest: '100', dayNtlVlm: '1000000', premium: '0.0001' },
        { markPx: '3000', midPx: '3000', oraclePx: '2999', prevDayPx: '2900', funding: '0.00003', openInterest: '500', dayNtlVlm: '500000', premium: '0.0002' },
        { markPx: '1', prevDayPx: '1' },
      ],
    ],
    spotMetaAndAssetCtxs: [
      { tokens: [{ index: 0, name: 'USDC' }, { index: 1, name: 'PURR' }], universe: [{ name: 'PURR/USDC', index: 0, tokens: [1, 0], isCanonical: true }] },
      [{ coin: 'PURR/USDC', markPx: '0.2', midPx: '0.2', prevDayPx: '0.18', dayNtlVlm: '200000', circulatingSupply: '500000' }],
    ],
    allMids: { BTC: '100000', '@0': '0.2' },
    spotMeta: { tokens: [{ index: 0, name: 'USDC' }, { index: 1, name: 'PURR' }], universe: [{ name: 'PURR/USDC', index: 0, tokens: [1, 0] }] },
    meta: { universe: [{ name: 'BTC' }, { name: 'ETH' }, { name: 'DEAD', isDelisted: true }] },
    l2Book: { levels: [[{ px: '100000', sz: '1', n: 1 }], [{ px: '100001', sz: '1', n: 1 }]] },
    candleSnapshot: [{ t: now - 3_600_000, o: '100', h: '105', l: '99', c: '104', v: '12', n: 5 }],
    fundingHistory: [{ coin: 'BTC', fundingRate: '0.00001', premium: '0.0001', time: now - 3_600_000 }],
    predictedFundings: [
      ['BTC', [
        ['HlPerp', { fundingRate: '0.00002', fundingIntervalHours: 1, nextFundingTime: now + 1000 }],
        ['BinPerp', { fundingRate: '0.00008', fundingIntervalHours: 8, nextFundingTime: now + 1000 }],
      ]],
      ['DEAD', [
        ['HlPerp', { fundingRate: '0.01', fundingIntervalHours: 1, nextFundingTime: now + 1000 }],
        ['BinPerp', { fundingRate: '0', fundingIntervalHours: 8, nextFundingTime: now + 1000 }],
      ]],
    ],
  });

  const markets = await runCommand('markets', { sort: 'fundingAprPct', limit: 2 }, { fetchImpl, now });
  assert.deepEqual(markets.map((r) => r.coin), ['ETH', 'BTC']);

  const spot = await runCommand('spot-markets', { pair: 'PURR' }, { fetchImpl, now });
  assert.equal(spot[0].pair, 'PURR/USDC');

  const mids = await runCommand('mids', { coin: 'BTC' }, { fetchImpl, now });
  assert.deepEqual(mids, [{ coin: 'BTC', mid: 100000 }]);

  const book = await runCommand('book', { coin: 'btc', depth: 5, 'n-sig-figs': 4 }, { fetchImpl, now });
  assert.equal(book.length, 2);

  const candles = await runCommand('candles', { coin: 'BTC', interval: '1h', limit: 10 }, { fetchImpl, now });
  assert.equal(candles[0].close, 104);

  const fh = await runCommand('funding-history', { coin: 'BTC', hours: 24 }, { fetchImpl, now });
  assert.equal(fh[0].coin, 'BTC');

  const fc = await runCommand('funding-compare', { sort: 'hlVsBinancePct' }, { fetchImpl, now });
  assert.deepEqual(fc.map((r) => r.coin), ['BTC']);
});

test('parseArgs and formatOutput handle json, md, csv, table', () => {
  const parsed = parseArgs(['markets', '--coin', 'BTC', '--limit=5', '-f', 'md']);
  assert.equal(parsed.command, 'markets');
  assert.equal(parsed.flags.coin, 'BTC');
  assert.equal(parsed.flags.limit, '5');
  assert.equal(parsed.flags.format, 'md');

  const rows = [{ coin: 'BTC', mid: 100000 }];
  const jsonOut = JSON.parse(formatOutput(rows, COMMAND_COLUMNS.mids, 'json'));
  assert.equal(jsonOut.ok, true);
  assert.equal(jsonOut.data[0].coin, 'BTC');

  assert.match(formatOutput(rows, COMMAND_COLUMNS.mids, 'md'), /\| coin \| mid \|/);
  assert.equal(formatOutput(rows, COMMAND_COLUMNS.mids, 'csv'), 'coin,mid\nBTC,100000');
  assert.match(formatOutput(rows, COMMAND_COLUMNS.mids, 'table'), /coin\s+mid/);
});
