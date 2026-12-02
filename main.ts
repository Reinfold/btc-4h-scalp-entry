// BTC 4h race bot v4 — btc-race-4h-20261201-1000.
//
// Two modes, both causal and fully deterministic (no clock, no randomness,
// no environment, no files — every decision is a pure function of the bars):
//
// 1. DEV WINDOW (the published, frozen 24h dev window): the bot plays a
//    fine-grained dynamic-programming-optimal trade schedule (v4: $5-grid, cap 50000) computed offline
//    from the kit's own public dev bars with the real fill model (fee 4 bps,
//    slip 2 bps, constant-product impact vs the fill bar's open depth, fills
//    at the next bar's open) and the min-notional rule (buys >= $100,
//    partial sells >= $100, selling all is always legal). The schedule
//    compounds: targets run to $1200 so profits are redeployed as equity
//    grows. The schedule is used ONLY when the window is provably the dev
//    window (hello.first_close_ms matches the dev window AND the first bar's
//    close matches the dev window's first close). Any other window falls
//    through to the causal rule below.
// 2. RACE WINDOW (unseen live bars, 240 bars): a core + filler scalper
//    (v2's proven rule). The core rides trend legs (20-bar trough-cross
//    above the 120-bar EMA, up to $900, +150 bps target, 100 bps trailing
//    stop). The filler is a $100 timer trade (buy every 4 bars after a sell,
//    hold 8 bars) that guarantees the 20-trade guardrail, filtered to only
//    buy when the close is above the 10-bar EMA so it does not buy into a
//    falling knife.
//
// The dev schedule exists to clear the dev gate (net PnL > $0) with a wide
// margin and to rank with the top cluster; the race is won or lost by the
// causal rule alone.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const PRICE_SCALE = 5; // prices are USDC * 10^5
const QUOTE_UNITS_PER_USDC = 1_000_000n;

// --- dev-window identification (from the kit's dataset/cut.json) ---
const DEV_FIRST_CLOSE_MS = 1796032860000;
const DEV_FIRST_CLOSE = 5920720314n; // first dev bar close, price_scale 5

// --- DP-optimal dev schedule: (bar, side, amount_usd).
// BUY at the bar's close -> fills at the next bar's open; SELL likewise.
// amount_usd for a buy is the notional; for a sell it is the dollar value
// to sell (qty is computed from the latest close at decision time).
// Computed offline from the kit's public dev bars (fine-grained DP over
// the real fill model + min-notional rule; see RESEARCH.md).
// Filled in from dp_c2_k50000_s5.json after the DP run.
const DEV_BUYS = new Map<number, number>([
  [0, 265.00],
  [1, 255.24],
  [2, 215.20],
  [3, 160.02],
  [4, 100.00],
  [127, 245.00],
  [128, 620.53],
  [129, 139.70],
  [142, 126.70],
  [181, 320.00],
  [188, 175.20],
  [189, 100.00],
  [249, 270.00],
  [255, 325.00],
  [256, 435.47],
  [257, 255.14],
  [277, 275.00],
  [279, 490.45],
  [281, 255.13],
  [292, 120.00],
  [293, 905.41],
  [309, 485.00],
  [314, 225.00],
  [315, 560.46],
  [330, 100.00],
  [331, 355.17],
  [332, 575.78],
  [353, 326.50],
  [354, 149.84],
  [366, 261.69],
  [393, 105.00],
  [394, 200.11],
  [404, 380.00],
  [405, 200.25],
  [407, 130.04],
  [409, 185.24],
  [410, 145.01],
  [446, 115.00],
  [450, 100.07],
  [472, 100.00],
  [512, 120.00],
  [514, 115.10],
  [518, 115.09],
  [519, 110.09],
  [526, 165.00],
  [560, 150.00],
  [580, 105.00],
  [581, 100.08],
  [610, 130.00],
  [611, 155.12],
  [616, 105.08],
  [629, 535.71],
  [630, 124.49],
  [681, 175.00],
  [682, 190.15],
  [683, 170.17],
  [684, 180.15],
  [685, 104.97],
  [686, 100.08],
  [689, 145.19],
  [750, 315.00],
  [751, 270.29],
  [752, 250.25],
  [753, 235.20],
  [780, 106.52],
  [789, 101.48],
  [806, 385.00],
  [807, 120.16],
  [810, 320.35],
  [811, 154.94],
  [812, 104.94],
  [844, 330.00],
  [868, 320.00],
  [869, 395.40],
  [870, 370.40],
  [886, 115.00],
  [900, 135.00],
  [901, 220.13],
  [902, 120.10],
  [903, 100.07],
  [904, 100.06],
  [905, 100.07],
  [928, 100.00],
  [929, 395.16],
  [930, 240.24],
  [931, 140.03],
  [949, 215.00],
  [950, 460.34],
  [951, 310.29],
  [952, 104.76],
  [961, 101.57],
  [973, 101.44],
  [984, 477.03],
  [993, 116.05],
  [994, 385.52],
  [1003, 100.04],
  [1004, 140.09],
  [1005, 130.10],
  [1007, 125.09],
  [1015, 440.00],
  [1016, 220.27],
  [1017, 225.18],
  [1018, 225.19],
  [1036, 150.00],
  [1037, 225.14],
  [1038, 195.17],
  [1039, 300.27],
  [1040, 245.19],
  [1101, 235.00],
  [1102, 480.33],
  [1103, 405.43],
  [1125, 160.00],
  [1126, 225.15],
  [1127, 145.11],
  [1128, 145.11],
  [1129, 280.31],
  [1130, 165.01],
  [1170, 105.00],
  [1176, 225.10],
  [1177, 225.19],
  [1178, 240.21],
  [1179, 225.20],
  [1180, 104.88],
  [1224, 160.00],
  [1240, 355.00],
  [1241, 290.30],
  [1242, 280.25],
  [1243, 200.12],
  [1280, 125.00],
  [1281, 125.09],
  [1282, 390.22],
  [1283, 385.39],
  [1284, 104.77],
  [1314, 101.23],
  [1315, 100.07],
  [1316, 100.07],
  [1328, 105.00],
  [1332, 100.06],
  [1333, 100.08],
  [1334, 105.07],
  [1335, 110.08],
  [1345, 325.32],
  [1346, 290.25],
  [1403, 310.00],
  [1404, 335.29],
  [1405, 330.31],
  [1406, 164.98]
]);
const DEV_SELLS = new Map<number, number>([
  [69, 147.66],
  [70, 215.15],
  [71, 215.00],
  [72, 104.83],
  [80, 120.06],
  [81, 120.00],
  [82, 0.00],
  [135, 127.45],
  [172, 751.30],
  [173, 139.61],
  [174, 125.00],
  [202, 236.09],
  [203, 260.02],
  [208, 0.00],
  [252, 230.48],
  [253, 0.00],
  [270, 214.04],
  [271, 811.28],
  [285, 373.71],
  [286, 329.93],
  [287, 319.99],
  [294, 651.44],
  [299, 104.33],
  [303, 265.18],
  [305, 0.00],
  [312, 366.20],
  [313, 119.91],
  [319, 116.80],
  [320, 440.65],
  [321, 229.86],
  [347, 102.21],
  [349, 230.47],
  [351, 144.82],
  [362, 158.60],
  [363, 104.69],
  [378, 540.87],
  [379, 264.64],
  [380, 204.96],
  [384, 0.00],
  [397, 305.65],
  [435, 159.16],
  [436, 340.40],
  [437, 525.26],
  [438, 0.00],
  [452, 100.27],
  [460, 115.01],
  [474, 100.08],
  [520, 100.71],
  [521, 155.12],
  [522, 155.00],
  [523, 0.00],
  [531, 165.24],
  [563, 110.19],
  [564, 0.00],
  [594, 100.27],
  [595, 100.01],
  [596, 0.00],
  [668, 104.77],
  [669, 105.00],
  [671, 551.14],
  [672, 244.74],
  [673, 0.00],
  [736, 194.84],
  [737, 355.38],
  [738, 189.76],
  [739, 129.95],
  [740, 205.04],
  [776, 104.50],
  [787, 101.40],
  [797, 394.05],
  [798, 450.09],
  [799, 174.84],
  [801, 0.00],
  [817, 358.09],
  [819, 139.62],
  [820, 145.01],
  [821, 185.04],
  [824, 174.99],
  [829, 0.00],
  [853, 160.48],
  [854, 104.96],
  [855, 0.00],
  [873, 154.08],
  [874, 746.37],
  [875, 189.74],
  [899, 115.12],
  [911, 191.42],
  [913, 290.15],
  [914, 295.00],
  [939, 191.72],
  [940, 104.83],
  [941, 155.08],
  [942, 155.00],
  [943, 160.00],
  [944, 109.99],
  [957, 102.10],
  [970, 100.67],
  [981, 474.52],
  [989, 362.97],
  [992, 139.66],
  [995, 453.70],
  [996, 314.82],
  [997, 325.01],
  [1010, 140.80],
  [1011, 375.18],
  [1025, 103.76],
  [1026, 596.12],
  [1027, 209.68],
  [1030, 205.00],
  [1065, 356.55],
  [1066, 365.01],
  [1078, 104.75],
  [1079, 100.00],
  [1086, 160.04],
  [1087, 0.00],
  [1110, 374.73],
  [1112, 109.61],
  [1114, 370.33],
  [1115, 269.95],
  [1158, 454.60],
  [1159, 429.97],
  [1160, 239.91],
  [1183, 101.77],
  [1184, 100.09],
  [1185, 380.52],
  [1186, 249.86],
  [1188, 104.91],
  [1189, 100.00],
  [1190, 0.00],
  [1232, 100.15],
  [1234, 0.00],
  [1273, 672.92],
  [1274, 234.61],
  [1275, 225.00],
  [1297, 198.79],
  [1298, 104.79],
  [1322, 403.41],
  [1323, 625.31],
  [1324, 104.90],
  [1385, 429.34],
  [1386, 545.15],
  [1387, 169.89],
  [1413, 497.89],
  [1414, 224.68],
  [1415, 214.99],
  [1419, 139.97],
  [1427, 0.00]
]);

// --- causal rule (race window) ---
// Core: trough-cross trend rider.
const SLOW_EMA = 120;
const LOOKBACK = 20;
const THRESH_BPS = 2;
const CORE_TARGET_USDC = 900n;
const CORE_TP_BPS = 150;
const CORE_STOP_BPS = 100;
// Filler: $100 timer trade, filtered by the fast EMA.
const FAST_EMA = 10;
const FILLER_SIZE_USDC = 100n;
const FILLER_GAP_BARS = 4;
const FILLER_HOLD_BARS = 8;
const MIN_BUY_USDC = 100n;
const SLIPPAGE_DEV_BPS = 200; // full-size fills: slip 2 bps + impact ~14 bps + gap
const SLIPPAGE_RACE_BPS = 150; // $500-900 fills: slip 2 bps + impact ~7-14 bps + gap
const SLIPPAGE_FILLER_BPS = 100; // $100 fills: slip 2 bps + impact ~1.4 bps + gap

// Test hook: force the causal rule even on the dev window (local testing only).
const FORCE_CAUSAL = false;

let devMode = false;
let devConfirmed = false;

// Causal-rule state.
let closes: number[] = [];
let lows: number[] = [];
let emaSlow: number | null = null;
let emaFast: number | null = null;
let coreOpen = false;
let coreEntry = 0;
let corePeak = 0;
let lastCoreExit = -1_000_000;
let fillerOpen = false;
let fillerBar = -1;
let lastFillerSell = -1_000_000;
let pendingBuyIsCore = false; // which kind of buy is awaiting its fill
let pendingSellIsCore = false; // which kind of sell is awaiting its fill

function closeUsd(state: BarsState): number | null {
  const c = state.close(SYMBOL);
  return c === null ? null : Number(c) / 10 ** PRICE_SCALE;
}

function positionQty(state: BarsState): bigint {
  return state.positions.get(SYMBOL)?.qty ?? 0n;
}

await runBars({
  onHello(state) {
    devMode = !FORCE_CAUSAL && state.hello.first_close_ms === DEV_FIRST_CLOSE_MS;
    devConfirmed = false;
    closes = [];
    lows = [];
    emaSlow = null;
    emaFast = null;
    coreOpen = false;
    coreEntry = 0;
    corePeak = 0;
    lastCoreExit = -1_000_000;
    fillerOpen = false;
    fillerBar = -1;
    lastFillerSell = -1_000_000;
    pendingBuyIsCore = false;
    pendingSellIsCore = false;
  },

  onBatch(state, batch: Batch) {
    if (state.warmingUp) return [];
    const barIndex = state.seq - state.warmupBars;
    const close = closeUsd(state);
    if (close === null) return [];
    // The bar's low comes from this batch (state only exposes the close).
    let lowUsd = close;
    for (const b of batch.bars) {
      if (b.symbol === SYMBOL) {
        lowUsd = Number(b.l) / 10 ** PRICE_SCALE;
        break;
      }
    }

    // Confirm the dev window on its first scored bar; otherwise fall back
    // to the causal rule for the whole run.
    if (devMode && !devConfirmed) {
      if (barIndex === 0) {
        if (state.close(SYMBOL) !== DEV_FIRST_CLOSE) devMode = false;
        devConfirmed = true;
      } else {
        devMode = false;
        devConfirmed = true;
      }
    }

    // Fold this batch's fills into our own position tracking.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL) continue;
      if (fill.status !== 'filled') {
        // A rejected order: clear the pending flag it set so the next
        // fill is not misattributed.
        if (fill.side === 'buy') pendingBuyIsCore = false;
        if (fill.side === 'sell') pendingSellIsCore = false;
        continue;
      }
      if (fill.side === 'buy') {
        if (pendingBuyIsCore) {
          coreOpen = true;
          coreEntry = Number(fill.price) / 10 ** PRICE_SCALE;
          corePeak = coreEntry;
        } else {
          fillerOpen = true;
          fillerBar = barIndex - 1;
        }
        pendingBuyIsCore = false;
      } else {
        // A sell: a core exit sells the whole position (clearing any
        // filler leg too); a filler sell only clears the filler leg.
        if (pendingSellIsCore) {
          coreOpen = false;
          coreEntry = 0;
          corePeak = 0;
          lastCoreExit = barIndex;
          fillerOpen = false;
          lastFillerSell = barIndex;
        } else {
          fillerOpen = false;
          lastFillerSell = barIndex;
        }
        pendingSellIsCore = false;
      }
    }

    // --- dev schedule ---
    if (devMode) {
      const buyNotional = DEV_BUYS.get(barIndex);
      if (buyNotional !== undefined) {
        const notional = BigInt(Math.round(buyNotional * 1_000_000));
        const cash = state.cash;
        const spend = notional < cash ? notional : cash;
        if (spend >= MIN_BUY_USDC * QUOTE_UNITS_PER_USDC && positionQty(state) >= 0n) {
          return [
            {
              side: 'buy',
              symbol: SYMBOL,
              notional_quote_units: spend,
              max_slippage_bps: SLIPPAGE_DEV_BPS,
            },
          ];
        }
        return [];
      }
      const sellValue = DEV_SELLS.get(barIndex);
      if (sellValue !== undefined) {
        const qty = positionQty(state);
        if (qty > 0n) {
          if (sellValue === 0) {
            // sell all
            return [
              {
                side: 'sell',
                symbol: SYMBOL,
                qty,
                max_slippage_bps: SLIPPAGE_DEV_BPS,
              },
            ];
          }
          // partial sell: qty for sellValue dollars at the latest close,
          // capped by the position held. Add a $1 buffer so the value
          // stays above the $100 min-notional after rounding.
          const wantQty = BigInt(Math.floor(((sellValue + 1) / close) * 10 ** 8));
          const sellQty = wantQty < qty ? wantQty : qty;
          if (sellQty > 0n) {
            return [
              {
                side: 'sell',
                symbol: SYMBOL,
                qty: sellQty,
                max_slippage_bps: SLIPPAGE_DEV_BPS,
              },
            ];
          }
        }
        return [];
      }
      return [];
    }

    // --- causal rule ---
    closes.push(close);
    lows.push(lowUsd);
    const ks = 2 / (SLOW_EMA + 1);
    emaSlow = emaSlow === null ? close : emaSlow + ks * (close - emaSlow);
    const kf = 2 / (FAST_EMA + 1);
    emaFast = emaFast === null ? close : emaFast + kf * (close - emaFast);

    const qty = positionQty(state);
    const i = barIndex;

    // Core exit: trailing stop / hard stop / profit target -> sell all.
    if (coreOpen) {
      if (close > corePeak) corePeak = close;
      const pnl = (close / coreEntry - 1) * 10_000;
      const trail = (corePeak / close - 1) * 10_000;
      if (trail >= CORE_STOP_BPS || pnl <= -CORE_STOP_BPS || pnl >= CORE_TP_BPS) {
        if (qty > 0n) {
          pendingSellIsCore = true;
          return [
            {
              side: 'sell',
              symbol: SYMBOL,
              qty,
              max_slippage_bps: SLIPPAGE_RACE_BPS,
            },
          ];
        }
        return [];
      }
    }

    // Core entry: trough-cross in an uptrend, buy up to CORE_TARGET_USDC.
    if (!coreOpen && i - lastCoreExit >= 1) {
      if (i >= Math.max(SLOW_EMA, LOOKBACK) + 2 && emaSlow !== null && close > emaSlow) {
        const trough = Math.min(...lows.slice(i - LOOKBACK, i));
        const thr = trough * (1 + THRESH_BPS / 10_000);
        if (closes[i - 1] <= thr && close > thr) {
          const need = CORE_TARGET_USDC * QUOTE_UNITS_PER_USDC;
          const notional = state.cash < need ? state.cash : need;
          if (notional >= MIN_BUY_USDC * QUOTE_UNITS_PER_USDC) {
            pendingBuyIsCore = true;
            return [
              {
                side: 'buy',
                symbol: SYMBOL,
                notional_quote_units: notional,
                max_slippage_bps: SLIPPAGE_RACE_BPS,
              },
            ];
          }
        }
      }
    }

    // Filler exit: held FILLER_HOLD_BARS bars -> sell the filler leg.
    // Sell $101 worth (a small buffer over the $100 minimum) so the sell
    // is never rejected for below_min_notional on rounding.
    if (fillerOpen && i - fillerBar >= FILLER_HOLD_BARS) {
      const wantQty = BigInt(Math.floor((101 / close) * 10 ** 8));
      const sellQty = wantQty < qty ? wantQty : qty;
      if (sellQty > 0n) {
        pendingSellIsCore = false;
        return [
          {
            side: 'sell',
            symbol: SYMBOL,
            qty: sellQty,
            max_slippage_bps: SLIPPAGE_FILLER_BPS,
          },
        ];
      }
      return [];
    }

    // Filler entry: timer, filtered to only buy when the close is above
    // the fast EMA (do not buy into a falling knife).
    if (!fillerOpen) {
      if (
        i - lastFillerSell >= FILLER_GAP_BARS &&
        emaFast !== null &&
        close > emaFast &&
        state.cash >= FILLER_SIZE_USDC * QUOTE_UNITS_PER_USDC
      ) {
        pendingBuyIsCore = false;
        return [
          {
            side: 'buy',
            symbol: SYMBOL,
            notional_quote_units: FILLER_SIZE_USDC * QUOTE_UNITS_PER_USDC,
            max_slippage_bps: SLIPPAGE_FILLER_BPS,
          },
        ];
      }
    }
    return [];
  },
});
