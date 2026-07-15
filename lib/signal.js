'use strict';

const BUY_THRESHOLDS = { strong: -0.20, normal: -0.10 };
const SELL_THRESHOLD = 0.10;

/** Classifies the base buy/sell signal purely from price-vs-30d-average. */
function classifySignal(pct30) {
  if (pct30 == null || !Number.isFinite(pct30)) return 'HOLD';
  if (pct30 <= BUY_THRESHOLDS.strong) return 'STRONG BUY';
  if (pct30 <= BUY_THRESHOLDS.normal) return 'BUY';
  if (pct30 >= SELL_THRESHOLD) return 'CONSIDER SELLING';
  return 'HOLD';
}

const MIN_DIPS_FOR_RECOVERY_JUDGEMENT = 3;
const WEAK_RECOVERY_RATE = 0.4;

/**
 * A "BUY" on price-vs-average alone can still be a bad trade — this looks past
 * the raw discount at whether it's actually a *resellable, historically-sound,
 * tax-profitable* opportunity, and returns why not when it isn't.
 */
function buildCautionReasons({ signal, lowLiquidity, recovery, estProfitAfterTax }) {
  const reasons = [];
  if (signal !== 'BUY' && signal !== 'STRONG BUY') return reasons;

  if (lowLiquidity) {
    reasons.push('Low trading volume — may be hard to resell');
  }
  if (recovery && recovery.dipsObserved >= MIN_DIPS_FOR_RECOVERY_JUDGEMENT && recovery.recoveryRate < WEAK_RECOVERY_RATE) {
    reasons.push(
      `Price rarely recovers after drops like this historically (${Math.round(recovery.recoveryRate * 100)}% of ${recovery.dipsObserved} past dips recovered)`
    );
  }
  if (estProfitAfterTax != null && estProfitAfterTax <= 0) {
    reasons.push('Not profitable after GE tax at the current exit target');
  }
  return reasons;
}

module.exports = { classifySignal, buildCautionReasons, BUY_THRESHOLDS, SELL_THRESHOLD };
