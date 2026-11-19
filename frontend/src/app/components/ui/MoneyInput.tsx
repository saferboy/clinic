import { InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  /** Butun son (so'm). Bo'sh bo'lsa '' */
  value: number | string;
  onChange: (value: number | '') => void;
};

/**
 * Pul kiritish maydoni: ekranda minglik ajratgich bilan ("1 250 000"),
 * qiymat esa butun son sifatida qaytariladi (backend @IsInt).
 */
export function MoneyInput({ value, onChange, ...rest }: Props) {
  const num = value === '' || value === null || value === undefined ? '' : Math.trunc(Number(value));
  const display = num === '' || Number.isNaN(num) ? '' : num.toLocaleString('ru-RU').replace(/,/g, ' ');

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={display}
      onChange={e => {
        const digits = e.target.value.replace(/\D/g, '');
        onChange(digits === '' ? '' : Number(digits));
      }}
    />
  );
}
