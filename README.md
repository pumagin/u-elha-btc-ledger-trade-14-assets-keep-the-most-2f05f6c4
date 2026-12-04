# BTC Ledger: Slow-Momentum Trend Bot

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/pumagin/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/pumagin/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Entry for the [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) bounty.

## What it is

`main.ts` is a trading bot (Node 22, stdlib only) that starts with 1 BTC
of paper money and trades ETH, SOL and RAY against BTC on 15-minute
candles. It reads one JSON candle line per line on stdin and answers
each with exactly one decision line on stdout (`hold`, or `buy`/`sell`
with a whole percent of total holdings), then exits when stdin closes.

## Strategy in one paragraph

15-minute returns of these pairs are mean-reverting, so single-candle
momentum loses to the 0.3% fee. The bot buys only after an asset has
risen more than 2% over the last 12 candles (3 hours), sells when that
12-candle return falls below −1%, cuts any position 2% below its fill
price, and sells everything if total equity drops 3% below its peak.
Each entry is 50% of total holdings, capped by the cash actually
available. Full reasoning, parameter choices and the practice result are
in [STRATEGY.md](STRATEGY.md).

## Practice result

Grade-local on the practice window (1–4 Dec 2026): score **1.0231 BTC**
(final 1.0448 BTC, worst drawdown 2.08%), 7 filled trades, 0 of 864
decisions rejected, two executions byte-identical.

## Run it

```sh
node main.ts < candles.ndjson
```

Referral: z9221bm1
