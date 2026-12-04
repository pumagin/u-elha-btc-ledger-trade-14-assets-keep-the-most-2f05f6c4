# Strategy: slow-momentum trend follower with drawdown control

## What the bot does

The bot trades ETH, SOL and RAY against BTC on 15-minute candles quoted
in BTC. It starts with 1 BTC of paper money and answers each candle line
with hold, buy or sell (20–100% of total holdings), filling at the next
candle's open with a 0.3% fee.

## The signal

Per asset, the bot keeps the last 13 closes and computes the return over
the last 12 candles (3 hours):

- **Buy** when the 12-candle return exceeds **+2%** and the bot holds
  none of that asset.
- **Sell** the whole position when the 12-candle return falls below
  **−1%**.

Why 12 candles and not 1: in the practice window (1–4 Dec 2026) the
15-minute returns of these pairs are mean-reverting (lag-1
autocorrelation about −0.13 for ETH and −0.16 for SOL), so the
kit's single-candle momentum baseline churns itself to death on fees
(practice score 0.62). Longer moves persist: a 2% move over 3 hours is
a real trend, and the threshold keeps the bot out of chop. The exit at
−1% is deliberately slower than the entry at +2% — tested on the
practice window, earlier exits (−0.5%, 0%) only added fee-paying
round trips and lowered the score.

## Risk controls

- **Position size 50% of total holdings** per entry, capped by the cash
  actually available (cash minus buys still waiting to fill). When the
  cap binds, the bot leaves a two-point margin: the replay's own equity
  can sit slightly above the bot's (a pending buy's position is marked
  at its latest close, not its fill open), and a buy sized exactly to
  the cash on hand could be rejected for insufficient BTC.
- **Stop-loss:** sell the whole position when its close falls 2% below
  its fill price.
- **Equity guard:** sell every held position when total equity falls 3%
  below its peak. The score is final BTC × (1 − worst drawdown), so a
  drawdown costs exactly as much as the same loss in final BTC.
- **No new buys in the final 4 steps:** a position opened there would
  be force-sold at the end for the fee after one candle of exposure.

## What it does not do

- No fitting to the practice window beyond the parameter choices above,
  which were checked for robustness across the two halves of the
  practice window (first half ≈ 0.99, second half ≈ 1.03) rather than
  picked as the argmax of the whole window.
- No randomness, no clock, no network: the same candles always give
  the same decisions.

## Practice-window result (grade-local, --driver process)

Score **1.0231 BTC** (final 1.0448 BTC, worst drawdown 2.08%),
7 filled trades (ETH 1, SOL 2, RAY 4), 0 of 864 decisions rejected,
two executions byte-identical.
