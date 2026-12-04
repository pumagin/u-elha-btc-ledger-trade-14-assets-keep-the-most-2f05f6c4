// BTC Ledger bot: slow-momentum trend follower with drawdown control.
//
// Idea (see STRATEGY.md for the full reasoning): 15-minute BTC-quoted
// returns are mean-reverting (lag-1 autocorrelation about -0.15 in the
// practice window), so single-candle momentum churns itself to death on
// the 0.3% fee. Longer moves persist: buy an asset only after it has
// risen more than 2% over the last 12 candles (3 hours), sell when that
// 12-candle return falls below -1%, and cut any position that drops 2%
// below its fill price. Sizing is 50% of total holdings per entry, capped
// by the cash actually available. No new buys in the final 4 steps: a
// position opened there would be force-sold at the end for the fee.
//
// The bot keeps its own exact ledger (BTC balance, quantities, latest
// closes, pending orders) so its decisions match the replay's accounting:
// a buy's spend is checked against cash minus buys still waiting to fill,
// and a fill is applied when the asset's next line arrives (its open is
// the fill price). Prices are compared as BigInts; returns as Number
// ratios of BigInts (deterministic IEEE-754, same input, same output).
// No randomness, no time, no network: two runs on the same candles give
// the same answers on every line.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON line in per candle, one
// JSON line out before the next is read; stdin ends after the last line.
// A line it cannot read is answered hold, so it stays in lockstep.

const STEP_MS = 15 * 60_000;
const START_PBTC = 1_000_000_000_000n; // 1 BTC in pBTC
const QTY_PER_UNIT = 10n ** 12n;
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000
const FEE_DEN = 10_000n;

// Strategy parameters (chosen on the practice window, checked for
// robustness across its two halves rather than fitted to its total).
const LOOKBACK = 12; // candles (3 hours) for the momentum return
const ENTRY_RET = 0.02; // buy when the 12-candle return exceeds +2%
const EXIT_RET = -0.01; // sell when it falls below -1%
const BUY_PCT = 50; // percent of total holdings per entry
const STOP_LOSS = 0.02; // sell when 2% below the fill price
const EQUITY_GUARD = 0.03; // sell all when equity is 3% below its peak
const NO_BUY_TAIL = 4; // no new buys in the final 4 steps
const WINDOW_STEPS = 288; // both windows are 288 steps (RULES.txt)

const HOLD = '{"action":"hold"}\n';

const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;
const value = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;

interface Pending {
  side: 'buy' | 'sell';
  amount: bigint; // buy: spend in pBTC; sell: quantity in 1e-12 units
  t: number; // the t of the line the order was decided on
}

interface AssetState {
  closes: bigint[]; // closes, newest last (kept to LOOKBACK + 1)
  qty: bigint;
  latest: bigint; // latest close seen
  held: boolean; // a filled position is open
  pending: Pending | null;
  entryOpen: bigint; // fill price of the open position (0 when none)
}

const assets = new Map<string, AssetState>();
let cash = START_PBTC; // BTC balance after observed fills
let peakEquity = START_PBTC;
let t0: number | null = null;

function assetState(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, latest: 0n, held: false, pending: null, entryOpen: 0n };
    assets.set(asset, s);
  }
  return s;
}

/** Total holdings: cash plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = cash;
  for (const s of assets.values()) if (s.qty > 0n) e += value(s.qty, s.latest);
  return e;
}

/**
 * Resolve the pending order of `s` against this line: it filled at this
 * candle's open when this is the very next step after the decision, and
 * was rejected (no candle at the next step) when the gap is longer.
 */
function resolvePending(s: AssetState, open: bigint, t: number): void {
  const p = s.pending;
  s.pending = null;
  if (p === null) return;
  if (t !== p.t + STEP_MS) return; // rejected: no candle at the next step
  if (p.side === 'buy') {
    const q = (afterFee(p.amount) * QTY_PER_UNIT) / open;
    if (q === 0n) return; // rejected at the fill: quantity floored to 0
    cash -= p.amount;
    s.qty += q;
    s.held = true;
    s.entryOpen = open;
  } else {
    const gross = value(p.amount, open);
    cash += afterFee(gross);
    s.qty -= p.amount;
    if (s.qty === 0n) {
      s.held = false;
      s.entryOpen = 0n;
    }
  }
}

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const tNum = t as number;
  const o = BigInt(open);
  const cl = BigInt(close);
  if (t0 === null) t0 = tNum;
  const step = Math.round((tNum - t0) / STEP_MS);

  const s = assetState(asset as string);
  resolvePending(s, o, tNum);
  s.latest = cl;
  s.closes.push(cl);
  if (s.closes.length > LOOKBACK + 1) s.closes.shift();

  const eq = equity();
  if (eq > peakEquity) peakEquity = eq;

  // Equity guard: a 3% drawdown from the peak sells everything held.
  if (s.held && eq < (peakEquity * BigInt(Math.round((1 - EQUITY_GUARD) * 10000))) / 10000n) {
    s.pending = { side: 'sell', amount: s.qty, t: tNum };
    return '{"action":"sell","pct":100}\n';
  }
  // Stop-loss: 2% below the fill price sells the whole position.
  if (s.held && s.entryOpen > 0n && cl * 100n < s.entryOpen * 98n) {
    s.pending = { side: 'sell', amount: s.qty, t: tNum };
    return '{"action":"sell","pct":100}\n';
  }
  if (s.closes.length <= LOOKBACK) return HOLD;

  const ret =
    Number(s.closes[s.closes.length - 1]) / Number(s.closes[s.closes.length - 1 - LOOKBACK]) - 1;

  if (!s.held && ret > ENTRY_RET) {
    if (step >= WINDOW_STEPS - NO_BUY_TAIL) return HOLD; // no late entries
    // Size by total holdings, capped by the cash actually available
    // (cash minus buys still waiting to fill). When the cap binds, the
    // replay's own equity can sit a little above this bot's (a pending
    // buy's position is marked at its latest close, not its fill open),
    // so leave a two-point margin: without it a buy sized exactly to
    // the cash on hand can be rejected for insufficient BTC, and this
    // bot would then wrongly believe it holds the position.
    let pct = BUY_PCT;
    const waiting = [...assets.values()].reduce(
      (sum, a) => (a.pending !== null && a.pending.side === 'buy' ? sum + a.pending.amount : sum),
      0n,
    );
    const available = cash - waiting;
    const maxPct = Number((available * 100n) / eq);
    if (maxPct < 20) return HOLD;
    if (pct >= maxPct) {
      if (maxPct < 22) return HOLD; // too tight to size safely
      pct = maxPct - 2;
    }
    if (pct < 20) return HOLD;
    const spend = (eq * BigInt(pct)) / 100n;
    s.pending = { side: 'buy', amount: spend, t: tNum };
    return `{"action":"buy","pct":${pct}}\n`;
  }
  if (s.held && ret < EXIT_RET) {
    s.pending = { side: 'sell', amount: s.qty, t: tNum };
    return '{"action":"sell","pct":100}\n';
  }
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
