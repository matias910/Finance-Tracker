import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";

import { api } from "../../lib/api";
import { formatCop, formatFxRate, formatMoney } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import type { FxTransferPayload, Transaction, TransactionWritePayload } from "../../lib/types";
import { FxTransferModal } from "./FxTransferModal";
import { TransactionFormModal } from "./TransactionFormModal";

const PAGE_SIZE = 50;

const TYPE_BADGE: Record<string, string> = {
  Income: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  Expense: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  Transfer: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  Lend: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  Return: "bg-teal-500/15 text-teal-300 border-teal-500/30",
};

export function TransactionsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState("");
  const [txnType, setTxnType] = useState("");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("");
  const [goalId, setGoalId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [missingFx, setMissingFx] = useState(searchParams.get("missing_fx") === "true");
  const [offset, setOffset] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null);
  const [fxModalOpen, setFxModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);

  const filterParams = {
    limit: PAGE_SIZE,
    offset,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(txnType ? { transaction_type: txnType } : {}),
    ...(accountId ? { account_id: accountId } : {}),
    ...(currency ? { currency } : {}),
    ...(goalId ? { goal_id: goalId } : {}),
    ...(dateFrom ? { date_from: dateFrom } : {}),
    ...(dateTo ? { date_to: dateTo } : {}),
    ...(missingFx ? { missing_fx: "true" } : {}),
  };

  const txnsQuery = useQuery({
    queryKey: queryKeys.transactions(filterParams),
    queryFn: () => api.listTransactions(filterParams),
  });

  const accountsQuery = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api.listAccounts(),
  });

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: () => api.listGoals(),
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api.transactionCategories(),
  });

  const fxQuery = useQuery({
    queryKey: queryKeys.fx,
    queryFn: () => api.fxCurrent(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: TransactionWritePayload) => api.createTransaction(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<TransactionWritePayload> }) =>
      api.updateTransaction(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, deleteLinked }: { id: number; deleteLinked: boolean }) =>
      api.deleteTransaction(id, deleteLinked),
    onSuccess: () => {
      setDeleteTarget(null);
      return invalidateFinanceData(queryClient);
    },
  });

  const fxTransferMutation = useMutation({
    mutationFn: (payload: FxTransferPayload) => api.createFxTransfer(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const resetFilters = () => {
    setSearch("");
    setTxnType("");
    setAccountId("");
    setCurrency("");
    setGoalId("");
    setDateFrom("");
    setDateTo("");
    setMissingFx(false);
    setOffset(0);
    setSearchParams({});
  };

  const data = txnsQuery.data;
  const totalCount = data?.count ?? 0;
  const pageStart = totalCount === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + PAGE_SIZE, totalCount);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-100">Transactions</h1>
          <p className="text-xs text-slate-400">
            Authoritative ledger with locked transaction FX rates and COP equivalents.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? "Available when online" : "Create linked FX conversion"}
            onClick={() => setFxModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-500/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-sky-400" />
            FX Transfer
          </button>
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? "Available when online" : "Create new transaction"}
            onClick={() => {
              setEditingTxn(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            New Transaction
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-[#101518] p-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <input
          type="text"
          aria-label="Search transactions"
          placeholder="Search description / category..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setOffset(0);
          }}
          className="col-span-2 rounded border border-slate-700 bg-[#0b0f12] px-2.5 py-1.5 text-slate-100 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
        />

        <select
          aria-label="Filter by type"
          value={txnType}
          onChange={(e) => {
            setTxnType(e.target.value);
            setOffset(0);
          }}
          className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1.5 text-slate-100 focus:border-emerald-400 focus:outline-none"
        >
          <option value="">All Types</option>
          <option value="Expense">Expense</option>
          <option value="Income">Income</option>
          <option value="Transfer">Transfer</option>
          <option value="Lend">Lend</option>
          <option value="Return">Return</option>
        </select>

        <select
          aria-label="Filter by account"
          value={accountId}
          onChange={(e) => {
            setAccountId(e.target.value);
            setOffset(0);
          }}
          className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1.5 text-slate-100 focus:border-emerald-400 focus:outline-none"
        >
          <option value="">All Accounts</option>
          {(accountsQuery.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by currency"
          value={currency}
          onChange={(e) => {
            setCurrency(e.target.value);
            setOffset(0);
          }}
          className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1.5 text-slate-100 focus:border-emerald-400 focus:outline-none"
        >
          <option value="">All Currencies</option>
          <option value="COP">COP</option>
          <option value="USD">USD</option>
        </select>

        <select
          aria-label="Filter by goal"
          value={goalId}
          onChange={(e) => {
            setGoalId(e.target.value);
            setOffset(0);
          }}
          className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1.5 text-slate-100 focus:border-emerald-400 focus:outline-none"
        >
          <option value="">All Goals</option>
          {(goalsQuery.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label="Filter date from"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setOffset(0);
          }}
          className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1.5 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
        />

        <input
          type="date"
          aria-label="Filter date to"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setOffset(0);
          }}
          className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1.5 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
        />

        <label className="col-span-2 flex items-center gap-2 text-slate-300">
          <input
            type="checkbox"
            checked={missingFx}
            onChange={(e) => {
              setMissingFx(e.target.checked);
              setOffset(0);
            }}
            className="rounded border-slate-600 bg-[#0b0f12] accent-emerald-500"
          />
          <span>Missing locked FX only (USD)</span>
        </label>

        <div className="col-span-2 flex items-center justify-end">
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-slate-400 underline underline-offset-2 hover:text-slate-200"
          >
            Clear filters
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#101518]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#141b1f] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-3 py-2.5 text-left">Date</th>
                <th className="px-3 py-2.5 text-left">Type</th>
                <th className="px-3 py-2.5 text-left">Accounts</th>
                <th className="px-3 py-2.5 text-left">Category / Description</th>
                <th className="px-3 py-2.5 text-left">Goal</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="px-3 py-2.5 text-right">FX Rate</th>
                <th className="px-3 py-2.5 text-right">COP Equiv.</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {txnsQuery.isLoading && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    Loading transactions...
                  </td>
                </tr>
              )}

              {!txnsQuery.isLoading && (data?.results.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No transactions match the current filters.
                  </td>
                </tr>
              )}

              {(data?.results ?? []).map((txn) => (
                <tr key={txn.id} className="transition hover:bg-slate-800/30">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-300 tabular-nums">
                    {txn.date}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        TYPE_BADGE[txn.transaction_type] ?? "border-slate-700 text-slate-300"
                      }`}
                    >
                      {txn.transaction_type}
                    </span>
                    {txn.transfer_id && (
                      <span className="ml-1.5 text-[10px] text-slate-500">{txn.transfer_id}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-300">
                    {txn.from_account_name && txn.to_account_name
                      ? `${txn.from_account_name} → ${txn.to_account_name}`
                      : (txn.from_account_name ?? txn.to_account_name ?? "—")}
                  </td>
                  <td className="max-w-xs px-3 py-2">
                    <div className="font-medium text-slate-200">{txn.category || "—"}</div>
                    {txn.description && (
                      <div className="truncate text-[11px] text-slate-500">{txn.description}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-400">
                    {txn.goal_name ?? "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-100 tabular-nums">
                    {formatMoney(txn.amount, txn.currency)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {txn.currency === "USD" ? (
                      txn.fx_rate ? (
                        <span className="text-slate-300" title="Locked FX rate">
                          {formatFxRate(txn.fx_rate)}
                        </span>
                      ) : (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          Floating
                        </span>
                      )
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-slate-300 tabular-nums">
                    {formatCop(txn.cop_equivalent)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isOffline}
                        title={isOffline ? "Available when online" : "Edit transaction"}
                        onClick={() => {
                          setEditingTxn(txn);
                          setFormOpen(true);
                        }}
                        aria-label={`Edit transaction ${txn.id}`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isOffline}
                        title={isOffline ? "Available when online" : "Delete transaction"}
                        onClick={() => setDeleteTarget(txn)}
                        aria-label={`Delete transaction ${txn.id}`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-slate-800 px-3 py-2 text-xs text-slate-400">
          <span className="tabular-nums">
            Showing {pageStart}–{pageEnd} of {totalCount}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={!data?.next}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 hover:bg-slate-800 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {formOpen && (
        <TransactionFormModal
          key={editingTxn ? `edit-${editingTxn.id}` : "new"}
          open={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditingTxn(null);
          }}
          accounts={accountsQuery.data ?? []}
          goals={goalsQuery.data ?? []}
          categories={categoriesQuery.data ?? { expense: [], income: [] }}
          liveFxRate={fxQuery.data?.rate ?? null}
          editing={editingTxn}
          isSubmitting={createMutation.isPending || updateMutation.isPending}
          onSubmit={async (payload) => {
            if (editingTxn) {
              await updateMutation.mutateAsync({ id: editingTxn.id, payload });
            } else {
              await createMutation.mutateAsync(payload);
            }
          }}
        />
      )}

      {/* FX Transfer Modal */}
      {fxModalOpen && (
        <FxTransferModal
          open={fxModalOpen}
          onClose={() => setFxModalOpen(false)}
          accounts={accountsQuery.data ?? []}
          goals={goalsQuery.data ?? []}
          liveFxRate={fxQuery.data?.rate ?? null}
          isSubmitting={fxTransferMutation.isPending}
          onSubmit={async (payload) => {
            await fxTransferMutation.mutateAsync(payload);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-[#111619] p-5 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-100">Delete Transaction?</h3>
            <p className="mt-2 text-xs text-slate-400">
              Delete {deleteTarget.transaction_type} of{" "}
              <strong className="text-slate-200 tabular-nums">
                {formatMoney(deleteTarget.amount, deleteTarget.currency)}
              </strong>{" "}
              on {deleteTarget.date}?
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              {deleteTarget.transfer_id && (
                <button
                  type="button"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate({ id: deleteTarget.id, deleteLinked: true })}
                  className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  Delete Linked Pair ({deleteTarget.transfer_id})
                </button>
              )}
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate({ id: deleteTarget.id, deleteLinked: false })}
                className="rounded-lg bg-rose-600/80 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Delete Row
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
