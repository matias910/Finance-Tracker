import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";

import { BrandMark } from "../../components/ui/BrandMark";
import { ApiError } from "../../lib/api";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { useAuth } from "./useAuth";

export function LoginPage() {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const { loginMutation } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!username.trim() || !password) {
      setErrorMessage("Please enter both username and password.");
      return;
    }

    try {
      await loginMutation.mutateAsync({ username: username.trim(), password });
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.detail);
      } else {
        setErrorMessage("Unable to sign in. Please check your connection.");
      }
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-hairline bg-surface p-8 shadow-2xl">
        {/* Whisper-soft top-edge radial ambient glow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-40 opacity-[0.06] dark:opacity-[0.12]"
          style={{
            background:
              "radial-gradient(ellipse 75% 100% at 50% 0%, var(--accent), transparent 72%)",
          }}
        />

        <div className="relative z-10 mb-7 flex flex-col items-center text-center">
          <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft/80 ring-1 ring-accent/20">
            <BrandMark className="h-7 w-7 text-accent" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-ink">Finance Tracker</h1>
          <p className="mt-1 text-xs text-muted">Sign in to continue</p>
        </div>

        <form onSubmit={handleSubmit} className="relative z-10 space-y-4" noValidate>
          <div>
            <label
              htmlFor="username"
              className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.12em] text-muted"
            >
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={loginMutation.isPending}
              className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3.5 py-2.5 text-sm text-ink placeholder:text-subtle focus:border-accent focus:outline-none"
              placeholder="owner"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.12em] text-muted"
            >
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loginMutation.isPending}
              className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3.5 py-2.5 text-sm text-ink placeholder:text-subtle focus:border-accent focus:outline-none"
              placeholder="••••••••••••"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
            >
              {errorMessage}
            </div>
          )}

          {!isOnline && (
            <div
              role="status"
              className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning"
            >
              You are offline. Sign-in requires an internet connection.
            </div>
          )}

          <button
            type="submit"
            disabled={loginMutation.isPending || !isOnline}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            {loginMutation.isPending ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
