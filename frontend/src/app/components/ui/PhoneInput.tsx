import { InputHTMLAttributes } from 'react';
import { formatPhoneInput } from '../../utils/phone';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onChange: (value: string) => void;
};

/**
 * Telefon kiritish maydoni (+998 90 123 45 67 maska).
 * Saqlashdan oldin normalizePhone() bilan +998901234567 ga o'giring.
 */
export function PhoneInput({ value, onChange, placeholder = '+998 90 123 45 67', ...rest }: Props) {
  return (
    <input
      {...rest}
      type="tel"
      inputMode="tel"
      value={formatPhoneInput(value)}
      placeholder={placeholder}
      onChange={e => onChange(formatPhoneInput(e.target.value))}
    />
  );
}
