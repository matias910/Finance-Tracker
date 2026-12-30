import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, X } from "lucide-react";

import { api, ApiError } from "../../lib/api";
import { formatMoney, isNegativeMoney } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import type { Account, AccountType, AccountWritePayload, Currency } from "../../lib/types";

const ACCOUNT_TYPES: AccountType[] = [
  "Bank",
  "Savings",
  "CDT",
  "Cash",
  "Receivable",
  "Credit Card",
  "Liability",
];

export function AccountsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("Bank");
  const [currency, setCurrency] = useState<Currency>("COP");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [isAvailable, setIsAvailable] = useState(true);
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api.listAccounts(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: AccountWritePayload) => api.createAccount(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<AccountWritePayload> }) =>
      api.updateAccount(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteAccount(id),
    onSuccess: () => {
      setActionError(null);
      return invalidateFinanceData(queryClient);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setActionError(err.detail);
      } else {
        setActionError("Unable to delete account.");
      }
    },
  });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setAccountType("Bank");
    setCurrency("COP");
    setOpeningBalance("0.00");
    setIsAvailable(true);
    setIncludeInNetWorth(true);
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (acc: Account) => {
    setEditing(acc);
    setName(acc.name);
    setAccountType(acc.account_type);
    setCurrency(acc.currency);
    setOpeningBalance(acc.opening_balance);
    setIsAvailable(acc.is_available);
    setIncludeInNetWorth(acc.include_in_net_worth);
    setIsActive(acc.is_active);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: AccountWritePayload = {
      name: name.trim(),
      account_type: accountType,
      currency,
      opening_balance: openingBalance.trim() || "0.00",
      is_available: isAvailable,
      include_in_net_worth: includeInNetWorth,
      is_active: isActive,
    };

    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.detail);
      } else {
        setFormError("Failed to save account.");
      }
    }
  };

  const accounts = accountsQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-100">Accounts</h1>
          <p className="text-xs text-slate-400">
            COP and USD accounts with liquidity and Net Worth inclusion flags.
          </p>
        </div>
        <button
          type="button"
          disabled={isOffline}
          title={isOffline ? "Available when online" : "Create new account"}
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Plus className="h-3.5 w-3.5" />
          New Account
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-200 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#101518]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#141b1f] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-3 py-2.5 text-left">Account</th>
                <th className="px-3 py-2.5 text-left">Type</th>
                <th className="px-3 py-2.5 text-center">Currency</th>
                <th className="px-3 py-2.5 text-center">Available?</th>
                <th className="px-3 py-2.5 text-center">Net Worth?</th>
                <th className="px-3 py-2.5 text-right">Opening Balance</th>
                <th className="px-3 py-2.5 text-right">Current Balance</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {accountsQuery.isLoading && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Loading accounts...
                  </td>
                </tr>
              )}

              {accounts.map((acc) => {
                const neg = isNegativeMoney(acc.current_balance);
                return (
                  <tr
                    key={acc.id}
                    className={`transition hover:bg-slate-800/30 ${
                      acc.is_active ? "text-slate-200" : "text-slate-500"
                    }`}
                  >
                    <td className="px-3 py-2.5 font-semibold">
                      {acc.name}
                      {!acc.is_active && (
                        <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                          Archived
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">{acc.account_type}</td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          acc.currency === "USD"
                            ? "bg-blue-500/15 text-blue-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {acc.currency}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={
                          acc.is_available ? "font-medium text-emerald-400" : "text-slate-500"
                        }
                      >
                        {acc.is_available ? "Yes" : "No"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={
                          acc.include_in_net_worth
                            ? "font-medium text-emerald-400"
                            : "text-slate-500"
                        }
                      >
                        {acc.include_in_net_worth ? "Yes" : "No"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">
                      {formatMoney(acc.opening_balance, acc.currency)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-bold tabular-nums ${
                        neg ? "text-rose-400" : "text-slate-100"
                      }`}
                    >
                      {formatMoney(acc.current_balance, acc.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isOffline}
                          title={isOffline ? "Available when online" : "Edit account"}
                          onClick={() => openEdit(acc)}
                          aria-label={`Edit account ${acc.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isOffline}
                          title={isOffline ? "Available when online" : "Delete account"}
                          onClick={() => deleteMutation.mutate(acc.id)}
                          aria-label={`Delete account ${acc.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#111619] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-100">
                {editing ? "Edit Account" : "New Account"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close account modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-400" htmlFor="acc-name">
                  Account Name
                </label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400" htmlFor="acc-type">
                    Type
                  </label>
                  <select
                    id="acc-type"
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as AccountType)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-slate-400" htmlFor="acc-currency">
                    Currency
                  </label>
                  <select
                    id="acc-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as Currency)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="COP">COP</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-slate-400" htmlFor="acc-opening">
                  Opening Balance
                </label>
                <input
                  id="acc-opening"
                  type="text"
                  inputMode="decimal"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={isAvailable}
                    onChange={(e) => setIsAvailable(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Count in Available COP</span>
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeInNetWorth}
                    onChange={(e) => setIncludeInNetWorth(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Include in Net Worth</span>
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Active account</span>
                </label>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                >
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {editing ? "Save Changes" : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
