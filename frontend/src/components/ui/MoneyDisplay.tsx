import { useAppSettings } from "../../lib/appSettings";
import { splitFormattedMoney, type NumberFormatPreference } from "../../lib/money";

interface MoneyDisplayProps {
  value: string;
  className?: string;
  numberFormat?: NumberFormatPreference;
}

export function MoneyDisplay({ value, className = "", numberFormat }: MoneyDisplayProps) {
  const settings = useAppSettings();
  const activeFormat = numberFormat ?? settings.numberFormat;
  const parts = splitFormattedMoney(value, activeFormat);

  if (parts.masked) {
    return (
      <span className={`inline-flex items-baseline whitespace-nowrap tabular-nums ${className}`}>
        {value}
      </span>
    );
  }

  return (
    <span className={`inline-flex items-baseline whitespace-nowrap tabular-nums ${className}`}>
      {parts.prefix && (
        <span className="mr-[0.06em] text-[0.72em] font-medium opacity-70">{parts.prefix}</span>
      )}
      <span>{parts.integer}</span>
      {parts.fraction && (
        <span className="text-[0.75em] font-medium opacity-65">{parts.fraction}</span>
      )}
    </span>
  );
}
