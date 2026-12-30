import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { ArrowLeftRight, LayoutDashboard, LogOut, Target, Wallet } from "lucide-react";

import { useAuth } from "../../features/auth/useAuth";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight, end: false },
  { to: "/accounts", label: "Accounts", icon: Wallet, end: false },
  { to: "/goals", label: "Goals", icon: Target, end: false },
];

export function AppShell() {
  const { user, logoutMutation } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#080b0e] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0d1216]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
          <div className="flex items-center gap-3 sm:gap-5">
            <span className="flex items-center gap-2 text-sm font-bold tracking-tight text-emerald-300">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
              <span className="hidden sm:inline">Finance Tracker</span>
            </span>

            <nav aria-label="Primary navigation" className="flex items-center gap-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:text-sm ${
                      isActive
                        ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35"
                        : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {user?.username && (
              <span className="hidden text-xs text-slate-400 md:inline">{user.username}</span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              disabled={logoutMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-3 py-3 sm:px-5 sm:py-4">
        <Outlet />
      </main>
    </div>
  );
}
