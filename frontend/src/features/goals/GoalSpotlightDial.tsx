import { CelebrationBurst } from "../../components/motion";
import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { useFormatters } from "../../lib/appSettings";
import { GOAL_COLOR_MAP, type GoalColorTokens } from "../../lib/goalCustomization";
import { useT } from "../../lib/i18n";
import { isZeroMoney, toChartCoordinate } from "../../lib/money";
import type { GoalMetrics } from "../../lib/types";

interface GoalSpotlightDialProps {
  goal: GoalMetrics;
  color: GoalColorTokens;
  celebrating?: boolean;
  onCelebrationComplete?: () => void;
}

const CX = 140;
const CY = 142;
const RADIUS = 104;
const START_ANGLE = 150;
const SWEEP_DEGREES = 240;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const ARC_LENGTH = CIRCUMFERENCE * (SWEEP_DEGREES / 360);

const TICK_COUNT = 25; // every 10 degrees across the 240° sweep
const TICKS = Array.from({ length: TICK_COUNT }, (_, idx) => {
  const angleDeg = START_ANGLE + idx * (SWEEP_DEGREES / (TICK_COUNT - 1));
  const rad = (angleDeg * Math.PI) / 180;
  const isMajor = idx % 6 === 0;
  const innerR = isMajor ? 115 : 118;
  const outerR = isMajor ? 124 : 122;
  return {
    idx,
    isMajor,
    x1: CX + innerR * Math.cos(rad),
    y1: CY + innerR * Math.sin(rad),
    x2: CX + outerR * Math.cos(rad),
    y2: CY + outerR * Math.sin(rad),
  };
});

export function GoalSpotlightDial({
  goal,
  color,
  celebrating = false,
  onCelebrationComplete,
}: GoalSpotlightDialProps) {
  const fmt = useFormatters();
  const t = useT();

  const completed = isZeroMoney(goal.remaining);
  const rawPct = toChartCoordinate(goal.progress_pct);
  const clampedPct = completed ? 100 : Math.min(100, Math.max(0, rawPct));
  const hasProgress = clampedPct > 0;

  const dashOffset = ARC_LENGTH * (1 - clampedPct / 100);
  const tipAngle = START_ANGLE + (clampedPct / 100) * SWEEP_DEGREES;
  const dialTone = completed ? GOAL_COLOR_MAP.emerald : color;

  return (
    <div className="relative mx-auto flex w-full max-w-[296px] flex-col items-center justify-center select-none">
      <CelebrationBurst active={celebrating} onComplete={onCelebrationComplete} />
      <svg
        viewBox="0 0 280 248"
        className="relative z-10 h-auto w-full overflow-visible"
        role="img"
        aria-label={`${goal.name} ${fmt.pct(goal.progress_pct, 1)}`}
      >
        {/* Calibrated watch-bezel perimeter tick marks */}
        <g aria-hidden="true">
          {TICKS.map((tick) => (
            <line
              key={tick.idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke="currentColor"
              strokeWidth={tick.isMajor ? 1.5 : 1}
              strokeLinecap="round"
              className={
                tick.isMajor
                  ? "text-muted/60 dark:text-muted/65"
                  : "text-subtle/45 dark:text-subtle/50"
              }
            />
          ))}
        </g>

        {/* Recessed bezel track */}
        <circle
          cx={CX}
          cy={CY}
          r={RADIUS}
          fill="none"
          stroke="var(--track)"
          strokeWidth={10}
          strokeDasharray={`${ARC_LENGTH} ${CIRCUMFERENCE}`}
          strokeLinecap="round"
          transform={`rotate(${START_ANGLE} ${CX} ${CY})`}
        />

        {/* Animated progress arc */}
        <circle
          cx={CX}
          cy={CY}
          r={RADIUS}
          fill="none"
          strokeWidth={10}
          strokeDasharray={`${ARC_LENGTH} ${CIRCUMFERENCE}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform={`rotate(${START_ANGLE} ${CX} ${CY})`}
          className={`${dialTone.arcStrokeClass} transition-[stroke-dashoffset,stroke,opacity] duration-[700ms] ease-[var(--ease-emphasized)] ${
            hasProgress ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Orbiting luminous comet-tip node (explicitly pinned to dial center CX, CY) */}
        {hasProgress && (
          <g
            aria-hidden="true"
            data-testid="spotlight-comet-tip"
            style={{
              transform: `rotate(${tipAngle}deg)`,
              transformOrigin: `${CX}px ${CY}px`,
            }}
            className="transition-[transform,opacity] duration-[700ms] ease-[var(--ease-emphasized)]"
          >
            <circle
              cx={CX + RADIUS}
              cy={CY}
              r={10.5}
              className={`${dialTone.glowFillClass} transition-colors duration-300`}
            />
            <circle
              cx={CX + RADIUS}
              cy={CY}
              r={4.25}
              className={`${dialTone.tipFillClass} transition-colors duration-300`}
            />
            <circle cx={CX + RADIUS} cy={CY} r={1.8} fill="rgba(255,255,255,0.92)" />
          </g>
        )}
      </svg>

      {/* Center hero readout */}
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center pt-5 text-center">
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-subtle">
          {completed ? t("goal.achieved") : t("goal.progress")}
        </span>
        <div
          data-testid="spotlight-dial-progress"
          className="mt-1 px-4 text-2xl font-semibold tracking-tight text-ink tabular-nums sm:text-[28px]"
        >
          <MoneyDisplay value={fmt.money(goal.progress, goal.currency)} animate />
        </div>
        <div className="mt-1 text-xs text-muted tabular-nums">
          {t("goal.of")}{" "}
          <span className="font-medium text-ink/85">
            {fmt.money(goal.target_amount, goal.currency)}
          </span>
        </div>
        <div
          className={`mt-2.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
            hasProgress ? `${dialTone.bgClass} ${dialTone.textClass}` : "bg-surface-2 text-muted"
          }`}
        >
          {fmt.pct(goal.progress_pct, 1)}
        </div>
      </div>
    </div>
  );
}
