import { useState } from "react";

import { useAppSettings } from "../../lib/appSettings";
import { splitFormattedMoney, type NumberFormatPreference } from "../../lib/money";
import { prefersReducedMotion } from "../motion/useAnimatedPresence";

interface MoneyDisplayProps {
  value: string;
  className?: string;
  numberFormat?: NumberFormatPreference;
  /**
   * Opt-in compositor-only vertical digit roll when the formatted string changes.
   * Keep `false` (default) on dense tables/feeds; enable selectively on hero figures.
   */
  animate?: boolean;
}

const DIGIT_RE = /^[0-9]$/;

function RollingChars({ text, prevText, tick }: { text: string; prevText: string; tick: number }) {
  const chars = Array.from(text);
  const prevChars = Array.from(prevText);
  const len = chars.length;
  const prevLen = prevChars.length;

  return (
    <>
      {chars.map((ch, idx) => {
        const rightIdx = len - 1 - idx;
        const prevCh = prevLen - 1 - rightIdx >= 0 ? prevChars[prevLen - 1 - rightIdx] : undefined;
        const changed = tick > 0 && DIGIT_RE.test(ch) && prevCh !== ch;
        return (
          <span
            key={changed ? `r-${rightIdx}-${tick}` : `s-${rightIdx}`}
            className={changed ? "money-digit-roll" : undefined}
          >
            {ch}
          </span>
        );
      })}
    </>
  );
}

export function MoneyDisplay({
  value,
  className = "",
  numberFormat,
  animate = false,
}: MoneyDisplayProps) {
  const settings = useAppSettings();
  const activeFormat = numberFormat ?? settings.numberFormat;
  const [tracked, setTracked] = useState<{ prev: string; current: string; tick: number }>({
    prev: value,
    current: value,
    tick: 0,
  });

  if (tracked.current !== value) {
    setTracked({ prev: tracked.current, current: value, tick: tracked.tick + 1 });
  }

  const parts = splitFormattedMoney(value, activeFormat);

  if (parts.masked) {
    return (
      <span className={`inline-flex items-baseline whitespace-nowrap tabular-nums ${className}`}>
        {value}
      </span>
    );
  }

  const shouldRoll = animate && tracked.tick > 0 && !prefersReducedMotion();
  const prevParts = shouldRoll ? splitFormattedMoney(tracked.prev, activeFormat) : null;
  const rollActive = Boolean(shouldRoll && prevParts && !prevParts.masked);

  return (
    <span className={`inline-flex items-baseline whitespace-nowrap tabular-nums ${className}`}>
      {parts.prefix && (
        <span className="mr-[0.06em] text-[0.72em] font-medium opacity-70">{parts.prefix}</span>
      )}
      <span>
        {rollActive && prevParts ? (
          <RollingChars text={parts.integer} prevText={prevParts.integer} tick={tracked.tick} />
        ) : (
          parts.integer
        )}
      </span>
      {parts.fraction && (
        <span className="text-[0.75em] font-medium opacity-65">
          {rollActive && prevParts ? (
            <RollingChars text={parts.fraction} prevText={prevParts.fraction} tick={tracked.tick} />
          ) : (
            parts.fraction
          )}
        </span>
      )}
    </span>
  );
}
