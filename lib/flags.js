'use strict';

const ABOVE_RANGE_STDDEVS = 1.5;
const VOLUME_FALLING_RATIO = 0.5;
const UNUSUAL_VOLUME_RATIO = 2.0;
const SPIKE_PCT = 0.15;

/**
 * Detects the "additional sell signal" conditions beyond the base price-vs-average
 * check: price breaking out of its normal range, volume drying up or spiking, and
 * sharp 24h moves in either direction.
 */
function detectFlags({ currentPrice, avg30, stddev30, volumeRatio, pct24h }) {
  const flags = [];

  if (stddev30 != null && avg30 != null && currentPrice > avg30 + ABOVE_RANGE_STDDEVS * stddev30) {
    flags.push({ key: 'aboveRange', label: 'Price above normal range' });
  }
  if (volumeRatio != null && volumeRatio < VOLUME_FALLING_RATIO) {
    flags.push({ key: 'volumeFalling', label: 'Volume falling' });
  }
  if (volumeRatio != null && volumeRatio > UNUSUAL_VOLUME_RATIO) {
    flags.push({ key: 'unusualVolume', label: 'Unusual volume detected' });
  }
  if (pct24h != null && pct24h >= SPIKE_PCT) {
    flags.push({ key: 'largeSpike', label: 'Large recent spike (24h)' });
  }
  if (pct24h != null && pct24h <= -SPIKE_PCT) {
    flags.push({ key: 'largeDrop', label: 'Large recent drop (24h)' });
  }

  return flags;
}

module.exports = { detectFlags };
