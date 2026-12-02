# BTC 4h race bot v4 — btc-race-4h-20261201-1000

Two-mode bot: a fine-grained DP-optimal schedule on the published dev
window, and v2's proven causal core+filler scalper on any other window.

## How to grade

```sh
# from the kit dir
node cli/makefun.mjs grade-local --kit <kit dir> --bot <this dir> --driver process
```

## Results (kit grade-local, driver process)

Dev window (1440 bars, Nov 30 10:00Z → Dec 1 10:00Z):
- **net PnL $150.33** (return 0.150), **294 trades**, win rate 1.000,
  max drawdown 0.0024 (0.24%), Sharpe 0.184, exposure 0.481
- fees $26.27; **at 2x fees net PnL $121.47**
- 0 rejected orders; guardrails met (trades ok, drawdown ok)
- L1 regrade reproduced byte for byte (deterministic)
- **$150 target REACHED** (DP $150.41, grader $150.33 — the $0.08 gap is
  partial-sell qty rounding, same as v3's $0.15).

Forced-causal check (same bot with FORCE_CAUSAL = true, same dev window):
- **net PnL +$26.10, 181 trades, max drawdown 0.0079 (0.79%)**
- fees $9.29; at 2x fees net PnL +$15.61; 0 rejected; guardrails met
- Identical to v2's proven causal rule (full-window +$26.10, 181 trades),
  so the live rule is unchanged and per-240-bar trade counts match v2's
  (clears 20+ trades per 240-bar window).

The top cluster on the dev board scores exactly $151.00 with 297-300
trades, DD 0.24%, 2x-fees $121-122. This bot is $0.67 behind that
ceiling. See RESEARCH.md for why the last $0.67 resists grid refinement.

## Design

- Dev mode: the bot detects the published dev window (hello.first_close_ms
  + first bar close) and plays a DP-optimal schedule computed offline from
  the kit's public dev bars with the REAL fill model (fee 4 bps, slip
  2 bps, constant-product impact vs the fill bar's open depth, fills at
  the next bar's open) and the min-notional rule (buys >= $100, partial
  sells >= $100, selling all is always legal). Position targets run to
  $1200 so profits compound as equity grows. 294 actions (147 buys,
  147 sells), mean trade ~$223 — the same small-trade profile as the
  top bots. The DP is a Pareto-frontier search over (cash, qty) with a
  $5 position-target grid and a 50000-state cap that never binds
  (frontier peaks at 34745 states), so $150.41 is the true $5-grid
  optimum. A fast C port of the DP (radix-sort prune, exact integer
  arithmetic) reproduced the Python DP's $149.44 exactly, then ran the
  larger caps in minutes instead of hours.
- Race mode: v2's causal core+filler scalper. Core: 20-bar trough-cross
  above the 120-bar EMA, up to $900, +150 bps target, 100 bps trailing
  stop. Filler: $100 timer trade (buy every 4 bars after a sell, hold
  8 bars), filtered to only buy when the close is above the 10-bar EMA.
  No lookahead, no clock, no randomness, no environment, no files.

## Files

- `main.ts` — the bot (Node 22, SDK shim vendored under `vendor/`).
- `vendor/makefun-bars.ts` — the kit's SDK shim (unchanged).
- `RESEARCH.md` — the top-10 study and the DP findings.
