import { useId } from "react";
import {
  Banknote,
  ChevronDown,
  HandCoins,
  Lock,
  Pencil,
  Scale,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import { Collapsible } from "../../components/motion";
import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { getAccountCardStyle, type AccountCardStyle } from "../../lib/accountCardStyles";
import type { useFormatters } from "../../lib/appSettings";
import type { TranslationKey } from "../../lib/i18n";
import type { Account } from "../../lib/types";

type Formatters = ReturnType<typeof useFormatters>;
type TranslateFn = (key: TranslationKey) => string;

interface BaseAccountCardProps {
  account: Account;
  isOffline: boolean;
  onEdit: (account: Account) => void;
  onDelete: (id: number) => void;
  fmt: Formatters;
  t: TranslateFn;
}

function EmvChipSvg() {
  const gradId = useId();
  return (
    <svg
      width="28"
      height="20"
      viewBox="0 0 28 20"
      fill="none"
      aria-hidden="true"
      className="shrink-0 opacity-85"
    >
      <rect
        x="0.75"
        y="0.75"
        width="26.5"
        height="18.5"
        rx="3.75"
        fill={`url(#${gradId})`}
        stroke="rgba(255,255,255,0.38)"
        strokeWidth="0.9"
      />
      <path
        d="M1 7.2H9.5M1 12.8H9.5M18.5 7.2H27M18.5 12.8H27M9.5 1V19M18.5 1V19"
        stroke="rgba(20,22,25,0.42)"
        strokeWidth="0.85"
      />
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="28" y2="20" gradientUnits="userSpaceOnUse">
          <stop stopColor="#E6DCC8" stopOpacity="0.88" />
          <stop offset="0.55" stopColor="#C8BA9E" stopOpacity="0.78" />
          <stop offset="1" stopColor="#A9997C" stopOpacity="0.82" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function ContactlessWaveSvg() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-white/60"
    >
      <path
        d="M4.2 10.6a4.2 4.2 0 0 0 0-5.2"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M7.2 12.3a6.8 6.8 0 0 0 0-8.6"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M10.2 14a9.4 9.4 0 0 0 0-12"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CardSurfaceDecor({ style }: { style: AccountCardStyle }) {
  return (
    <>
      {/* Subtle top-edge specular rim for crisp Dark-mode separation */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
      />

      {style.motif === "vault" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-4 -bottom-5 text-white/[0.06]"
        >
          <ShieldCheck className="h-28 w-28 stroke-[1.15]" />
        </span>
      )}

      {style.motif === "certificate" && (
        <>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-2 rounded-[16px] border ${style.accentClass}`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-4 bottom-4 left-0 w-1 rounded-r-full bg-white/30"
          />
        </>
      )}

      {style.motif === "banknote" && (
        <>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-2.5 rounded-[14px] border border-dashed ${style.accentClass}`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-3.5 left-3.5 h-1.5 w-1.5 rounded-full bg-white/25"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-3.5 right-3.5 h-1.5 w-1.5 rounded-full bg-white/25"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3.5 left-3.5 h-1.5 w-1.5 rounded-full bg-white/25"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 bottom-3.5 h-1.5 w-1.5 rounded-full bg-white/25"
          />
        </>
      )}
    </>
  );
}

function ArchetypeHeaderMotif({ style }: { style: AccountCardStyle }) {
  switch (style.motif) {
    case "emv":
    case "metal":
      return (
        <div className="flex items-center gap-1.5">
          <EmvChipSvg />
          <ContactlessWaveSvg />
        </div>
      );
    case "vault":
      return (
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white/80 ring-1 ring-white/12">
          <ShieldCheck className="h-3.5 w-3.5 stroke-[1.8]" />
        </span>
      );
    case "certificate":
      return (
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white/85 ring-1 ring-white/15">
          <Lock className="h-3.5 w-3.5 stroke-[1.8]" />
        </span>
      );
    case "banknote":
      return (
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white/85 ring-1 ring-white/15">
          <Banknote className="h-3.5 w-3.5 stroke-[1.8]" />
        </span>
      );
    default:
      return null;
  }
}

/**
 * Desktop & Tablet Landscape (lg+) physical wallet card in a responsive gallery.
 */
export function WalletGalleryCard({
  account,
  isOffline,
  onEdit,
  onDelete,
  fmt,
  t,
}: BaseAccountCardProps) {
  const style = getAccountCardStyle(account);

  return (
    <article
      data-archetype={style.archetype}
      style={style.surfaceStyle}
      className={`relative flex min-h-[208px] flex-col justify-between overflow-hidden rounded-[22px] p-5 transition-transform duration-[var(--dur-med)] ease-[var(--ease-emphasized)] hover:-translate-y-0.5 ${style.containerClass} ${
        account.is_active ? "" : "opacity-65"
      }`}
    >
      <CardSurfaceDecor style={style} />

      {/* Top row: Account Identity + Physical Motif */}
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold tracking-tight text-white">
              {account.name}
            </h3>
            {!account.is_active && (
              <span className="shrink-0 rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white/75">
                {t("acc.archived")}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${style.badgeClass}`}
            >
              {account.account_type}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide ${style.currencyBadgeClass}`}
            >
              {account.currency}
            </span>
          </div>
        </div>

        <ArchetypeHeaderMotif style={style} />
      </div>

      {/* Middle row: Live Balance + quiet Credit Card accent */}
      <div className="relative z-10 my-4 flex items-baseline justify-between gap-2">
        <div className={`text-2xl font-semibold tracking-tight tabular-nums ${style.balanceClass}`}>
          <MoneyDisplay value={fmt.money(account.current_balance, account.currency)} />
        </div>
        {style.archetype === "credit" && (
          <span
            aria-hidden="true"
            className={`font-mono text-xs tracking-[0.22em] ${style.accentClass}`}
          >
            ••••
          </span>
        )}
      </div>

      {/* Bottom row: Opening Balance, Status Pills, Edit/Delete */}
      <div className="relative z-10 flex items-end justify-between gap-2 border-t border-white/12 pt-3">
        <div className="min-w-0 space-y-1.5">
          <div className="truncate text-[11px] text-white/70 tabular-nums">
            {t("acc.opening")}: {fmt.money(account.opening_balance, account.currency)}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                account.is_available
                  ? "bg-emerald-300/18 text-emerald-100"
                  : "bg-white/10 text-white/75"
              }`}
            >
              {!account.is_available && <Lock className="h-2.5 w-2.5" />}
              {account.is_available ? t("acc.liquid") : t("acc.locked")}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 ${
                account.include_in_net_worth
                  ? "bg-white/12 text-white/85"
                  : "bg-white/6 text-white/55"
              }`}
            >
              {account.include_in_net_worth ? t("acc.netWorth") : t("acc.excludedNetWorth")}
            </span>
          </div>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("acc.edit")}
            onClick={() => onEdit(account)}
            aria-label={`Edit account ${account.name}`}
            className="rounded-full p-1.5 text-white/75 transition hover:bg-white/14 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("acc.delete")}
            onClick={() => onDelete(account.id)}
            aria-label={`Delete account ${account.name}`}
            className="rounded-full p-1.5 text-white/75 transition hover:bg-rose-400/20 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}

interface WalletStackCardProps extends BaseAccountCardProps {
  index: number;
  isExpanded: boolean;
  prevIsExpanded: boolean;
  onToggle: () => void;
}

/**
 * Mobile & Tablet Portrait (<lg) Apple Wallet overlapping deck card.
 * Keeps a ~72px scannable header lip above the overlap line and transitions
 * sibling margins cleanly on expand so controls below are never overlapped.
 */
export function WalletStackCard({
  account,
  index,
  isExpanded,
  prevIsExpanded,
  onToggle,
  isOffline,
  onEdit,
  onDelete,
  fmt,
  t,
}: WalletStackCardProps) {
  const style = getAccountCardStyle(account);
  const bodyId = `wallet-card-body-${account.id}`;

  // Clearance geometry: collapsed card is ~92px tall (72px header lip + 20px peek strip).
  // `-mt-5` (-20px) overlaps only the peek strip, leaving the full header lip unobstructed.
  // When card i expands, card i gets slight top clearance (`mt-2.5`) and card i+1 gets `mt-3.5`.
  const overlapClass =
    index === 0 ? "mt-0" : prevIsExpanded ? "mt-3.5" : isExpanded ? "mt-2.5" : "-mt-5";

  return (
    <article
      data-archetype={style.archetype}
      data-expanded={isExpanded ? "true" : "false"}
      style={{ ...style.surfaceStyle, zIndex: isExpanded ? 20 : index + 1 }}
      className={`wallet-stack-card relative overflow-hidden rounded-[22px] transition-transform duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${overlapClass} ${style.containerClass} ${
        isExpanded ? "-translate-y-0.5 ring-white/25 dark:ring-white/25" : "translate-y-0"
      } ${account.is_active ? "" : "opacity-70"}`}
    >
      <CardSurfaceDecor style={style} />

      {/* Header Lip Trigger (~72px) — native button, never nested around Edit/Delete */}
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={bodyId}
        onClick={onToggle}
        className="relative z-10 flex w-full items-center justify-between gap-3 px-4 pt-3.5 pb-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white/70"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold tracking-tight text-white">
              {account.name}
            </span>
            {!account.is_active && (
              <span className="shrink-0 rounded-full bg-white/12 px-1.5 py-0.5 text-[9px] font-medium text-white/75">
                {t("acc.archived")}
              </span>
            )}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${style.badgeClass}`}
            >
              {account.account_type}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${style.currencyBadgeClass}`}
            >
              {account.currency}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-right">
          <span
            className={`text-[15px] font-semibold tracking-tight tabular-nums ${style.balanceClass}`}
          >
            <MoneyDisplay value={fmt.money(account.current_balance, account.currency)} />
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 text-white/60 transition-transform duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
              isExpanded ? "rotate-180 text-white/90" : ""
            }`}
          />
        </div>
      </button>

      {/* Compact ~20px peek strip when collapsed so final card stays balanced & overlap never clips lip */}
      {!isExpanded && (
        <div
          aria-hidden="true"
          className="relative z-10 flex h-5 items-center justify-between px-4 pb-2 text-[10px] text-white/45"
        >
          <span>{t("acc.tapToInspect")}</span>
          {style.archetype === "credit" && <span className="font-mono tracking-[0.2em]">••••</span>}
        </div>
      )}

      {/* Smoothly expanded card body */}
      <Collapsible open={isExpanded} durationMs={260}>
        <div id={bodyId} className="relative z-10 space-y-3.5 px-4 pt-1 pb-4">
          <div className="flex items-center justify-between border-t border-white/12 pt-3">
            <ArchetypeHeaderMotif style={style} />
            {style.archetype === "credit" ? (
              <span
                aria-hidden="true"
                className={`font-mono text-xs tracking-[0.22em] ${style.accentClass}`}
              >
                ••••
              </span>
            ) : (
              <span className="text-[10px] text-white/55">{t("acc.tapToCollapse")}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/75">
            <span className="tabular-nums">
              {t("acc.opening")}: {fmt.money(account.opening_balance, account.currency)}
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                  account.is_available
                    ? "bg-emerald-300/18 text-emerald-100"
                    : "bg-white/10 text-white/75"
                }`}
              >
                {!account.is_available && <Lock className="h-2.5 w-2.5" />}
                {account.is_available ? t("acc.liquid") : t("acc.locked")}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 ${
                  account.include_in_net_worth
                    ? "bg-white/12 text-white/85"
                    : "bg-white/6 text-white/55"
                }`}
              >
                {account.include_in_net_worth ? t("acc.netWorth") : t("acc.excludedNetWorth")}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isOffline}
              title={isOffline ? t("common.offlineDisabled") : t("acc.edit")}
              onClick={() => onEdit(account)}
              aria-label={`Edit account ${account.name}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1.5 text-[11px] font-medium text-white transition-[background-color,transform] hover:bg-white/20 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Pencil className="h-3 w-3" />
              {t("acc.edit")}
            </button>
            <button
              type="button"
              disabled={isOffline}
              title={isOffline ? t("common.offlineDisabled") : t("acc.delete")}
              onClick={() => onDelete(account.id)}
              aria-label={`Delete account ${account.name}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-400/18 px-3 py-1.5 text-[11px] font-medium text-rose-100 transition-[background-color,transform] hover:bg-rose-400/28 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Trash2 className="h-3 w-3" />
              {t("acc.delete")}
            </button>
          </div>
        </div>
      </Collapsible>
    </article>
  );
}

/**
 * Calm, borderless tonal receipt/ledger slip for Receivable & Liability accounts.
 */
export function ObligationSlip({
  account,
  isOffline,
  onEdit,
  onDelete,
  fmt,
  t,
}: BaseAccountCardProps) {
  const style = getAccountCardStyle(account);
  const isReceivable = style.archetype === "receivable";
  const Icon = isReceivable ? HandCoins : Scale;

  return (
    <article
      data-archetype={style.archetype}
      className={`relative flex flex-col justify-between gap-3 overflow-hidden rounded-2xl p-4 transition-colors ${style.containerClass} ${
        account.is_active ? "" : "opacity-65"
      }`}
    >
      {/* Subtle tonal receipt top/side tint */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-3 bottom-3 left-0 w-1 rounded-r-full ${
          isReceivable ? "bg-positive/60" : "bg-expense/60"
        }`}
      />

      <div className="flex items-start justify-between gap-3 pl-2">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.accentClass}`}
          >
            <Icon className="h-4 w-4 stroke-[1.85]" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-ink">{account.name}</h3>
              {!account.is_active && (
                <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted">
                  {t("acc.archived")}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className={`rounded-full px-2 py-0.5 font-medium ${style.badgeClass}`}>
                {isReceivable ? t("acc.obligation.owedToYou") : t("acc.obligation.youOwe")}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-semibold ${style.currencyBadgeClass}`}
              >
                {account.currency}
              </span>
            </div>
          </div>
        </div>

        <div
          className={`shrink-0 text-right text-base font-semibold tabular-nums ${style.balanceClass}`}
        >
          <MoneyDisplay value={fmt.money(account.current_balance, account.currency)} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2.5 pl-2 text-[11px] text-muted">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums">
            {t("acc.opening")}: {fmt.money(account.opening_balance, account.currency)}
          </span>
          <span className="text-subtle">·</span>
          <span>
            {account.include_in_net_worth ? t("acc.netWorth") : t("acc.excludedNetWorth")}
          </span>
        </div>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("acc.edit")}
            onClick={() => onEdit(account)}
            aria-label={`Edit account ${account.name}`}
            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("acc.delete")}
            onClick={() => onDelete(account.id)}
            aria-label={`Delete account ${account.name}`}
            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-expense disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
