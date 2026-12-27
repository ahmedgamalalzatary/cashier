const POWERS_OF_TEN = [
  1n,
  10n,
  100n,
  1_000n,
  10_000n,
  100_000n,
  1_000_000n,
  10_000_000n,
  100_000_000n,
  1_000_000_000n,
];

export function decimalToScaled(value: string, scale: number) {
  const [whole = '0', fraction = ''] = value.split('.');
  return (
    BigInt(whole || '0') * POWERS_OF_TEN[scale] +
    BigInt(fraction.padEnd(scale, '0').slice(0, scale) || '0')
  );
}

export function numberToScaled(value: number, scale: number) {
  return decimalToScaled(value.toFixed(scale), scale);
}

export function formatScaled(value: bigint, scale: number) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const divisor = POWERS_OF_TEN[scale];
  const whole = absolute / divisor;
  const fraction = (absolute % divisor).toString().padStart(scale, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

export function roundDivide(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n) return -roundDivide(-numerator, denominator);
  return (numerator + denominator / 2n) / denominator;
}

export function costAtScaleNineToCents(value: bigint) {
  return roundDivide(value, 10_000_000n);
}
