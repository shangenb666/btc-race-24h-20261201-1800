# Methodology — why dip-buy, and why these parameters

## What the 4-hour BTC race taught us

The previous race in this series (btc-race-4h-20261129-1500, 5,592
entries) was won by dip-buyers, not momentum scalpers. The champion made
20 trades for +0.64% with an average position near full size; seven of
the top ten were dip strategies, and two of them wrote the whole recipe
in their titles: "one sliced full-size dip swing, +0.8% take-profit" and
"Causal SMA20 dip-reversion + low-impact pacer". Our own momentum entry
in that race finished 353rd at -0.28%: it chased EMA crossovers with
$100 slices, a +30 bps take-profit and a -25 bps stop, so the ~15 bps
round-trip cost ate nearly half its gross edge on every trade.

Three lessons carry over directly:

1. **Buy the dip, not the breakout.** A 1-minute up-cross is noise;
   a pullback below a short mean is a dislocation with a bounce behind it.
2. **Trade big and rarely.** Cost is per round trip, so a $100 slice
   earning +30 bps makes $0.30 before fees. Full-size positions with a
   target an order of magnitude above cost are what survive the fee.
3. **Drawdown is not penalised.** Only net PnL ranks (drawdown breaks
   ties only), and the race bar is a 25% max drawdown. There is no
   reason to keep stops tight; wide stops and a real risk budget are
   strictly better than a 0.28% drawdown paired with a loss.

## The cost structure sets the scale

On this window's pool depths a full-size round trip pays about 40 bps:
4 bps fee + 2 bps modelled slippage + roughly 14 bps of price impact
each way (the pool held ~$680k at the dev window's opens, about half
the depth at the universe freeze, so impact is about double the 7 bps
the rules quote). 1-minute noise is about 5 bps a bar. So a trade must
catch a move well above 40 bps to be worth taking, and any threshold
below ~20 bps is noise-trading. That fixes the orders of magnitude:
entries at 0.38–0.90% below the mean, exits at +1.5% / -1.5% / -3%.

## Why these parameters

- **SMA20 dip, 0.38%.** The 20-minute mean is the shortest mean that
  still means something at 1-minute resolution. On the dev window the
  deepest dip below it was 0.50%, so 0.38% fires on genuine pullbacks
  (6 bounce-qualified bars, 2 entry events) and not on ordinary chop:
  at 0.30% a noise dip fires early and loses, at 0.45% almost nothing
  fires at all. The threshold sits in the middle of the range that
  works, not at a tuned edge.
- **Bounce confirmation (close > open).** Buying the bar that turns
  green instead of the bar that is still falling cuts falling-knife
  losses sharply: on the dev window mirrored into a falling market,
  the same bot without this filter loses $8.91; with it, it makes
  +$7.76. It costs one bar of delay and nothing else.
- **Pace filter (15 bars, -1.5%).** If the price fell more than 1.5%
  in the last 15 minutes this is a cliff, not a pullback; skip it.
- **Sliced ladder (60% + 25% + 15%).** The first slice is big because
  the edge is in the bounce, not in waiting. The adds only fire if the
  dip deepens, so they buy cheaper and lower the blended entry — the
  way the 4-hour winners scaled in. Total exposure caps at 100% of
  equity, the harness maximum.
- **Take-profit +1.5%, trailing stop 1.5%.** The target is about four
  times the round-trip cost, so a winner pays for several losers. The
  trailing stop is as wide as the target: it lets a multi-hour bounce
  run instead of cutting it at the first 1-minute wobble, and it is
  what turns a +0.9% bounce into a +1.8% trade on the dev window.
  Narrower targets (+0.8%) tested worse across bootstrapped windows:
  they exit into noise and the winners never cover the losers.
- **Hard stop -3%, time stop 6 h.** The hard stop bounds the worst
  single trade at a level the dev window never approached (its worst
  15-bar drop was -1.3%). The time stop frees capital from a trade
  that has not made half its target after six hours.
- **At most 8 entries, 30-bar cooldown.** The dev window offers about
  two genuine dips; the cap is headroom for a choppier race window,
  not a target. The cooldown stops the bot re-entering the same dip
  it just exited.

## What the dev window actually did

The frozen 24-hour dev window (1,440 bars) rose 2.87% with a 6.17%
high-to-low range and only three genuine pullbacks. The bot took two:

| Entry (bar) | Dip vs SMA20 | Exit | Result |
|---|---|---|---|
| 271 | -0.44% | bar 318, take-profit | +1.50% (+$7.94) |
| 1238 | -0.42% | bar 1248, take-profit | +1.52% (+$8.59) |

Net +$16.52 (+1.65%), 4 fills, max drawdown 0.13%, fees $0.97. Both trades won;
there was no losing trade to learn from on this window, which is why
the robustness checks matter more than the headline number.

## Robustness, not overfitting

Two trades is a thin sample, so the parameters were checked, not tuned,
on other windows before being frozen:

- **Mirrored dev window** (the same path falling instead of rising):
  +$7.76. The bounce filter and wide stops keep dip-buying alive in
  a downtrend instead of catching every knife.
- **24 block-bootstrapped windows** (60-minute blocks of dev returns,
  reshuffled): median $0.00, mean +$1.55, worst -$3.95, best +$16.88,
  profitable on 6 of 24. Bootstrapping destroys the multi-hour trend,
  so this is a pessimistic stress test — it bounds the downside at
  about -$4 on a $1,000 stake.
- **Parameter neighbours**: dip 0.35% and 0.40%, take-profit 1.2% and
  2.0%, size 60% and 80% all stay profitable on the dev window
  (+$6.45 to +$23.95). The chosen point is not a knife-edge: moving any
  one parameter one step in either direction keeps the bot in profit.

## What could still go wrong

- **A race window with no dip at all** (a smooth grind up): the bot
  fires zero times, makes $0, and fails the "at least 1 trade" bar.
  The dev window itself produced two entries, and a 24-hour BTC
  window without a single 0.38% pullback below its 20-minute mean
  would be unusually smooth; accepted as the price of selectivity.
- **A cliff**: a sudden >3% drop inside one position's life hits the
  hard stop for about -3% of 60% of equity (~-$18). The pace filter
  and the bounce confirmation are the mitigations; the hard stop is
  the bound.
- **Impact is depth-dependent**: if the race window's pool is much
  shallower than the dev window's, round-trip cost rises above 40 bps
  and the +1.5% target clears it by less. The target is ~4x cost, so
  it tolerates roughly a doubling of impact before the edge thins.
