# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/shangenb666/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/shangenb666/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A long-only dip-buying bot for Coinbase Wrapped BTC (cbBTC) on 1-minute bars: it buys pullbacks below the 20-minute mean once the dip bar turns green, scales in with a sliced ladder if the dip deepens, and rides the bounce to a wide +1.5% take-profit.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=xt6z1twn&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>

## Strategy in one paragraph

Entry fires when the close sits at least 0.38% below the 20-bar SMA, the
dip bar closes above its own open (the price is turning, not still
falling), and the last 15 bars have not fallen more than 1.5% (no falling
knife). The first slice is 60% of equity; if the dip deepens to 0.60%
below the SMA it adds 25%, and at 0.90% it adds 15% more. Exits: +1.5%
take-profit on the blended fill price, a trailing stop 1.5% below the
post-entry peak, a hard stop 3% below entry, and a 6-hour time stop when
the trade has not made half its target. At most 8 entries per window, 30
bars of cooldown after every exit. Full reasoning, parameter choices and
the lessons from the 4-hour BTC race that shaped them: see
[METHODOLOGY.md](METHODOLOGY.md).

## Backtest (dev window, kit's frozen 24 h)

Graded locally with the kit's own grader
(`node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver process`):

- Net PnL: **+$16.52** on $1,000 starting capital (+1.65%)
- Trades: 2 round trips (4 fills), win rate 100%, max drawdown 0.13%
- Fees paid: $0.97; the two runs' action logs match byte for byte
  (L1 reproduced: true)
- Both round trips won (+1.50% and +1.52% vs their blended fill prices);
  no losing trade

The entry is profitable on the dev window, so it passes the dev gate and
races. Robustness checks (same parameters, no retuning): on the dev window
mirrored into a falling market it still makes +$7.76, and across 24
block-bootstrapped 24-hour windows the median is $0.00, the mean +$1.55,
the worst -$3.95 — losses stay bounded while the upside is kept.

## Files

- `main.ts` — the bot (the entrypoint the grader runs)
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, unmodified
- `METHODOLOGY.md` — why dip-buying, and why each parameter is what it is
- `LICENSE` — MIT
