// Dip-and-Ride — a dip-buying BTC bot for btc-race-24h-20261201-1800
//
// Long-only swing bot for cbBTC on 1-minute bars. It buys pullbacks, not
// breakouts: when the price dips a real distance below its 20-minute mean
// and the dip bar itself turns green again, it buys a large slice, adds
// more if the dip deepens, and rides the bounce to a wide take-profit.
// Everything about the sizing follows from what the 4-hour BTC race
// taught us (see METHODOLOGY.md): few trades, full-size positions,
// a take-profit an order of magnitude above the ~40 bps round-trip cost,
// and a trailing stop wide enough to survive 1-minute noise.
//
// Design summary (full reasoning in METHODOLOGY.md):
//   * Entry: close at least 0.38% below the 20-bar SMA, on a bar that
//     closes above its own open (the dip is turning), and the last
//     15 bars have not fallen more than 1.5% (no falling knife).
//   * Size: 60% of equity on the first slice, +25% if the dip deepens
//     to 0.60% below the SMA, +15% more at 0.90% (a sliced ladder).
//   * Exits: +1.5% take-profit on the blended fill price, a trailing
//     stop 1.5% below the post-entry peak, a hard stop 3% below entry,
//     and a 6-hour time stop when the trade has not made half its
//     target. At most 8 entries per window, 30 bars of cooldown after
//     every exit.
//   * Costs: a full-size round trip pays about 40 bps on this window's
//     pool depths (4 bps fee + 2 bps slippage + ~14 bps impact each
//     way), so the +1.5% target clears costs roughly four times over.
//   * Determinism: no wall clock, no environment, no randomness. Every
//     decision is a pure function of the bars seen so far, so two runs
//     on the same data produce byte-identical orders.
//
// Protocol: agent-fun/bars-replay/v1, via the kit SDK shim vendored under
// vendor/makefun-bars.ts (byte-for-byte copy of the kit's sdk/makefun-bars.ts).
// Node 22, standard library only, erasable TypeScript.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// ---- Tunable parameters ---------------------------------------------------
// A full-size round trip pays about 40 bps on this window's pool depths,
// and 1-minute noise is about 5 bps a bar, so every threshold here sits
// well above the noise and several times above the cost.
const SMA_BARS = 20; // dip reference: the 20-minute mean
const DIP_PCT = 0.0038; // entry: close 0.38% below the 20-bar SMA
const LADDER_1_PCT = 0.006; // first add: dip deepens to 0.60% below SMA
const LADDER_2_PCT = 0.009; // second add: dip deepens to 0.90% below SMA
const PACE_BARS = 15; // pace filter lookback
const PACE_MAX_DROP_PCT = 0.015; // skip the entry if the last 15 bars fell over 1.5%
const TAKE_PROFIT_PCT = 0.015; // +1.5% from the blended fill price
const TRAIL_PCT = 0.015; // trailing stop: 1.5% below the post-entry peak
const HARD_STOP_PCT = 0.03; // hard stop: 3% below the blended fill price
const TIME_STOP_BARS = 360; // exit after 6 h without half the target
const COOLDOWN_BARS = 30; // wait after an exit before re-entering
const MAX_ENTRIES = 8; // at most eight entries in the whole window
const FIRST_SLICE_FRACTION = 0.6; // share of equity on the first slice
const LADDER_1_FRACTION = 0.25; // share of equity on the first ladder add
const LADDER_2_FRACTION = 0.15; // share of equity on the second ladder add
const MAX_SLIPPAGE_BPS = 100; // 1%: covers 2 bps modelled slippage + impact
const MIN_NOTIONAL = 1_000_000n; // 1 USDC, in quote units

// ---- Running state ----------------------------------------------------------
const closes: number[] = []; // close prices in USDC, oldest first
let smaSum = 0; // running sum of the closes inside the SMA window

let entryPrice = 0; // blended fill price of the open position (USDC)
let entryQty = 0n; // quantity held, in qty-scale units
let entrySeq = -1; // seq of the bar the position's first fill landed on
let peakSinceEntry = 0; // highest close seen while holding
let entriesMade = 0; // entries filled so far this window
let lastExitSeq = -10_000; // seq of the most recent exit decision
let ladderUsed = 0; // bitmask of ladder levels already added (1, 2)

// Fold the fills the harness reports for the previous batch into the
// position tracking. A buy fill blends into the entry price; a sell fill
// that empties the position clears it.
function applyFills(state: BarsState, batch: Batch): void {
  const sym = state.symbols.get(SYMBOL);
  const priceScale = sym === undefined ? 5 : sym.price_scale;
  for (const fill of batch.fills) {
    if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
    const price = Number(fill.price) / 10 ** priceScale;
    const qty = BigInt(fill.qty);
    if (!Number.isFinite(price) || price <= 0 || qty <= 0n) continue;
    if (fill.side === 'buy') {
      if (entryQty === 0n) {
        entryPrice = price;
        entrySeq = batch.seq;
        peakSinceEntry = price;
        entriesMade += 1;
      } else {
        // Blended entry price, quantity-weighted, from the fills'
        // prices (fees excluded: the take-profit is measured against
        // what the fills actually paid, which is what the grader
        // reports). A ladder add that fills above the peak so far
        // lifts the peak with it.
        entryPrice = (entryPrice * Number(entryQty) + price * Number(qty)) / Number(entryQty + qty);
        if (price > peakSinceEntry) peakSinceEntry = price;
      }
      entryQty += qty;
    } else {
      entryQty -= qty;
      if (entryQty <= 0n) {
        entryQty = 0n;
        entryPrice = 0;
        entrySeq = -1;
        peakSinceEntry = 0;
        ladderUsed = 0;
      }
    }
  }
}

function shouldExit(close: number, seq: number): boolean {
  if (entryQty === 0n || entryPrice <= 0) return false;
  const ret = close / entryPrice - 1;
  // Fixed take-profit: bank a real move instead of giving it back.
  if (ret >= TAKE_PROFIT_PCT) return true;
  // Trailing stop below the post-entry peak. At 1.5% it is wide enough to
  // survive 1-minute noise (about 5 bps a bar) and narrow enough to keep
  // most of a multi-hour bounce.
  if (peakSinceEntry > 0 && close <= peakSinceEntry * (1 - TRAIL_PCT)) return true;
  // Hard stop below entry: bound the worst single trade.
  if (ret <= -HARD_STOP_PCT) return true;
  // Time stop: a position that has not made half its target after 6 hours
  // is closed, so capital is not parked in a dead trade for the rest of
  // the race.
  if (entrySeq >= 0 && seq - entrySeq >= TIME_STOP_BARS && ret < TAKE_PROFIT_PCT / 2) return true;
  return false;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    if (state.warmingUp) return [];
    applyFills(state, batch);

    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const closeRaw = state.close(SYMBOL);
    if (closeRaw === null) return [];
    const sym = state.symbols.get(SYMBOL);
    const priceScale = sym === undefined ? 5 : sym.price_scale;
    const close = Number(closeRaw) / 10 ** priceScale;
    const open = Number(bar.o) / 10 ** priceScale;
    if (!Number.isFinite(close) || close <= 0 || !Number.isFinite(open) || open <= 0) return [];

    // Update the 20-bar SMA with this bar's close.
    closes.push(close);
    smaSum += close;
    if (closes.length > SMA_BARS) smaSum -= closes.shift() as number;

    const pos = state.positions.get(SYMBOL);
    const qty = pos === undefined ? 0n : pos.qty;
    const holding = qty > 0n;

    if (holding) {
      // Reconcile with the fills actually reported: the harness is the
      // source of truth for what is held.
      if (entryQty === 0n) {
        entryQty = qty;
        entryPrice = close;
        entrySeq = state.seq;
        peakSinceEntry = close;
      }
      if (close > peakSinceEntry) peakSinceEntry = close;
      if (shouldExit(close, state.seq)) {
        lastExitSeq = state.seq;
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      // Ladder: the dip deepened while holding, so add a slice at a
      // better price. Each level fires once per position.
      if (closes.length >= SMA_BARS) {
        const sma = smaSum / SMA_BARS;
        const ladder: Array<[number, number, number]> = [
          [1, LADDER_1_PCT, LADDER_1_FRACTION],
          [2, LADDER_2_PCT, LADDER_2_FRACTION],
        ];
        for (const [level, dipPct, fraction] of ladder) {
          if (ladderUsed & level) continue;
          if (close >= sma * (1 - dipPct)) continue;
          let add = (state.equity * BigInt(Math.round(fraction * 1000))) / 1000n;
          const room = state.weightRoom(SYMBOL);
          if (add > room) add = room;
          if (add > state.cash) add = state.cash;
          if (add < MIN_NOTIONAL) continue;
          ladderUsed |= level;
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: add, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    // Flat: consider an entry. The SMA needs a full window first.
    if (entriesMade >= MAX_ENTRIES) return [];
    if (state.seq - lastExitSeq < COOLDOWN_BARS) return [];
    if (closes.length < SMA_BARS) return [];
    const sma = smaSum / SMA_BARS;

    // A genuine dip: the close sits at least 0.38% below the 20-minute
    // mean. On the dev window the deepest dip was 0.50%, so this fires
    // on real pullbacks and not on ordinary noise.
    if (close >= sma * (1 - DIP_PCT)) return [];
    // Bounce confirmation: the dip bar itself closes above its open, so
    // the price is turning instead of still falling.
    if (close <= open) return [];
    // Pace filter: skip a cliff. If the last 15 bars fell more than 1.5%
    // this is a falling knife, not a pullback.
    if (closes.length > PACE_BARS) {
      const fifteenAgo = closes[closes.length - 1 - PACE_BARS];
      if (close / fifteenAgo - 1 < -PACE_MAX_DROP_PCT) return [];
    }

    let notional = (state.equity * BigInt(Math.round(FIRST_SLICE_FRACTION * 1000))) / 1000n;
    const room = state.weightRoom(SYMBOL);
    if (notional > room) notional = room;
    if (notional > state.cash) notional = state.cash;
    if (notional < MIN_NOTIONAL) return [];

    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  },
});
