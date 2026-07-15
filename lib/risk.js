'use strict';

const CV_HIGH = 0.12; // 30d stddev/avg above this alone is enough to call it high risk
const CV_MEDIUM = 0.05;
const DANGEROUS_CV = 0.15; // combined with low liquidity, this is the specific "avoid" case requested

/** Coefficient of variation: how big a typical daily swing is, relative to price. Null when data's too thin to judge. */
function coefficientOfVariation(stddev30, avg30) {
  if (stddev30 == null || avg30 == null || avg30 <= 0) return null;
  return stddev30 / avg30;
}

/** @returns {'Low'|'Medium'|'High'|'Unknown'} */
function classifyRisk({ stddev30, avg30, lowLiquidity }) {
  const cv = coefficientOfVariation(stddev30, avg30);
  if (cv == null) return 'Unknown';
  if (lowLiquidity || cv > CV_HIGH) return 'High';
  if (cv > CV_MEDIUM) return 'Medium';
  return 'Low';
}

/** Unstable price AND thin volume together — the specific combination worth a hard warning, not just a risk tier. */
function isDangerous({ stddev30, avg30, lowLiquidity }) {
  const cv = coefficientOfVariation(stddev30, avg30);
  return !!lowLiquidity && cv != null && cv > DANGEROUS_CV;
}

module.exports = { classifyRisk, isDangerous, coefficientOfVariation, CV_HIGH, CV_MEDIUM, DANGEROUS_CV };
