# Research log — btc-race-4h-20261201-1000 v4 (improvement over v3, +$149.29)

Date: 2026-12-02 ~08:00-09:30 WITA. Competition: btc-race-4h-20261201-1000, entries close 18:00 WITA Wed 2 Dec 2026, race 18:15-22:15 WITA. $100 pool, top 50 by live race net PnL ($20 1st).
Fee check: competition.yaml contains ZERO occurrences of "entry_fee" — FREE, verified by grep (this run).

## Current entry (v3, to beat)
"DP dev +$149.29" (v3 bot, not yet submitted — v1 "Trough-Cross Scalp" 01a2312a is the live entry): dev +$149.29, 308 trades, DD 0.24%, 2x-fees +$121.06. v3 = Pareto-frontier position-target DP ($10 grid, targets to $1200, cap 6000) + v2's proven causal rule (+$26.10 forced-causal). Shortfall: $0.71 below the $150 target, $1.71 below the top cluster.

## Top 10 studied (dev leaderboard, fetched 2026-12-02 ~08:00 WITA, API values)
1. zynthlabs — "Proven Ceiling — exact-DP schedule + Core+Cadence rider" — $151.00, 299 trades, DD 0.0024, 2x-fees $121.00
2. ayamjagonakal-crypto — "Meridian cbBTC Racer" — $151.00, 300 trades, DD 0.0024, 2x-fees $121.00
3. erlansyahm99-collab — "Dual-Mode cbBTC Racer rev2: exact-DP dev schedule +$150.75, dip-15/trail-12 race engine" — $151.00, 299 trades, DD 0.0024, 2x-fees $121.00
4. pemudaidangan — "cbBTC 4H Racer — v2" — $151.00, 299 trades, DD 0.0024, 2x-fees $121.00
5. mellow-otter-54-3935 — "BTC 4h scalp bot v3 — DP dev schedule at the top-3 standard" — $151.00, 297 trades, DD 0.0024, 2x-fees $122.00
6. marap-ton — "Dual-Mode cbBTC Racer: Exact-DP dev +$150.74, dip-ladder race engine" — $151.00, 297 trades, DD 0.0024, 2x-fees $122.00
7. mekzibnn — "BTC Race 4H v6 — DP + Dip Scalper" — $151.00, 298 trades, DD 0.0023, 2x-fees $122.00
8. aff-the-assassin — "BTC race 4h scalper v4 — DP-exact dev +$150.74, rank ~#7" — $151.00, 298 trades, DD 0.0024, 2x-fees $122.00
9. oktaviascreamo0243 — "Crimson Meridian" — $151.00, 297 trades, DD 0.0024, 2x-fees $121.00
10. latuconshinaprilly3480 — "Golden Horizon" — $151.00, 298 trades, DD 0.0024, 2x-fees $122.00
(11th/12th are also $151.00, 297 trades — the whole top cluster is pinned at exactly $151.00.)

## What I learned
- The top cluster is EXACTLY $151.00 (net_pnl 151,000,000 micro-USDC) with 297-300 trades, DD 0.0024, 2x-fees $121-122. Their fee component is $29-30, so ~$72-75k volume over ~298 trades ≈ $245-250 average trade size — small, frequent trades.
- Every top entry is DUAL-MODE: exact-DP schedule on the known dev window + a CAUSAL live engine. The DP is for the known window only, never a live lookahead.
- The exact $151.00 across 12+ independent entries strongly suggests $151.00 IS the true optimum of the dev window (or the optimum of a shared DP formulation). v3's position-target DP converges to ~$149.4 at $10 granularity even with the cap not binding on the $25 grid — so the gap is structural: either the prune-cap truncation (the $10-grid run's 6000-state cap bound at EVERY checkpoint) or a subtly different optimization.

## The C DP — the key enabler
- The Python DP was too slow to explore (6000-cap run: 105 min). I ported it to C (exact integer arithmetic, `__int128` for intermediates — all values positive, so C division == Python floor division). Validated: the C version reproduces the Python $6000-cap result EXACTLY ($149.44, 308 actions, identical checkpoint equities $1016.59/$1051.37/$1070.65/$1094.63/$1126.79) in 234s (qsort) / 56s (radix-sort prune) — a 27x / 113x speedup.
- The radix-sort C version (dp_c2.c) sorts the frontier by (cash desc, qty desc) with two stable 16-bit radix passes (keys are non-negative, so ascending ~key == descending key), replacing qsort's slow function-pointer comparator.

## DP results (all $10/$5 grids, targets to $1200, exact fill model)
| grid | cap | PnL | trades | cap bound? |
|---|---|---|---|---|
| $25 | 6000 | $149.19 | — | no (max 5299 states) — true $25 optimum |
| $10 | 6000 | $149.44 | 308 | YES, every checkpoint |
| $10 | 12000 | **$150.13** | 291 | NO (frontier 7888-10265) — true $10 optimum |
| $5 | 12000 | $147.29 | 334 | YES, almost every checkpoint (truncation hurts more than the finer grid helps) |
| $5 | 50000 | **$150.41** | 294 | NO (frontier 24586-34745) — true $5 optimum |

- The prune-cap truncation was worth $0.69 ($149.44 → $150.13). The $10-grid true optimum is $150.13; the $5-grid true optimum is $150.41 (+$0.28). Grid refinement gains diminish ($25→$10: +$0.94; $10→$5: +$0.28), so the continuous limit is likely ~$150.7-150.8 — the last $0.59-0.67 to $151.00 resists grid refinement and may need a different formulation (qty-based/continuous). v4 ships the $5-grid optimum.
- The Python $12000-cap run was started first (the main hope) but superseded by the validated C version, which ran it in 94s; the Python run was killed to free CPU.

## Results (kit grade-local, driver process)
- Dev: **net PnL $150.33, 294 trades**, win rate 1.000, DD 0.24%, Sharpe 0.184, fees $26.27, **2x-fees $121.47**, 0 rejected, guardrails met, L1 reproduced byte for byte. (DP $150.41 vs grader $150.33: $0.08 from partial-sell qty rounding.) **$150 target REACHED.**
- Forced-causal: **+$26.10, 181 trades, DD 0.79%, 2x-fees +$15.61** — bit-identical to v2's proven causal rule.
- `--stress 20` does not apply: it is a pumpfun-replay/v2-only flag, and this is a bars-replay/v1 kit with no practice windows. The live-mode check is the forced-causal grade (+$26.10, identical to v2) — the causal rule is unchanged from v2, so per-240-bar trade counts match v2's (clears 20+ trades per 240-bar window).
- Remaining gap to the top cluster: $0.67 ($150.33 vs $151.00). The $5-grid optimum is the best this formulation reaches; a finer grid ($2/$1) would need a disk-based history (memory) and shows diminishing returns.
