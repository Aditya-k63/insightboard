'use client';

import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

export interface LoginFormProps {
  /** GitHub OAuth is only offered when the OAuth app is configured. */
  githubEnabled: boolean;
}

/**
 * Credentials + (optional) GitHub sign-in.
 *
 * `signIn` with `redirect: false` keeps the error handling local: an invalid
 * password renders an inline message instead of bouncing the user around.
 */
export function LoginForm({ githubEnabled }: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('callbackUrl') ?? '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsPending(true);

    const result = await signIn('credentials', {
      email,
      password,
      redirect: false,
      callbackUrl,
    });

    setIsPending(false);

    if (!result || result.error) {
      setError('Those credentials did not match any account.');
      return;
    }

    router.push(result.url ?? callbackUrl);
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-400">Email</span>
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="w-full rounded-lg border border-surface-border bg-surface px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent"
            placeholder="you@company.com"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-400">Password</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="w-full rounded-lg border border-surface-border bg-surface px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent"
            placeholder="••••••••"
          />
        </label>

        {error ? (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-soft disabled:opacity-60"
        >
          {isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {githubEnabled ? (
        <>
          <div className="flex items-center gap-3 text-[11px] uppercase tracking-wide text-slate-600">
            <span className="h-px flex-1 bg-surface-border" />
            or
            <span className="h-px flex-1 bg-surface-border" />
          </div>
          <button
            type="button"
            onClick={() => void signIn('github', { callbackUrl })}
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-slate-600"
          >
            Continue with GitHub
          </button>
        </>
      ) : null}
    </div>
  );
}
