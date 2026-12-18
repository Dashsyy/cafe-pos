import { formatMoney, inOtherCurrency, money, type Currency } from '@cafe-pos/shared';

/** A price in the main currency, with the other currency below it (KH-01). */
export function Price({ amount, currency, khrPerUsd, sign = false }: { amount: number; currency: Currency; khrPerUsd: number; sign?: boolean }) {
  const main = money(currency, amount);
  const other = inOtherCurrency(main, khrPerUsd);
  const plus = sign && amount > 0 ? '+' : '';
  return (
    <span className="price">
      <span className="price-main">
        {plus}
        {formatMoney(main)}
      </span>
      <span className="price-other">
        {plus}
        {formatMoney(other)}
      </span>
    </span>
  );
}
