'use client';

import { useCallback, useState, useTransition } from 'react';

import type { ApiKeySummary } from '@/lib/api-key-types';
import { formatRelativeTime } from '@/lib/format';

/**
 * API key management.
 *
 * The plaintext key is rendered exactly once, right after it is created. It
 * is never sent to the browser again - the server only keeps a hash.
 */

export function ApiKeyManager({
  projectId,
  initialKeys,
}: {
  projectId: string;
  initialKeys: ApiKeySummary[];
}) {
  const [keys, setKeys] = useState<ApiKeySummary[]>(initialKeys);
  const [name, setName] = useState('');
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/v1/keys?projectId=${encodeURIComponent(projectId)}`);
    if (!response.ok) return;
    const body = (await response.json()) as { keys: ApiKeySummary[] };
    setKeys(body.keys);
  }, [projectId]);

  const onCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Give the key a name of at least 2 characters.');
      return;
    }

    startTransition(async () => {
      const response = await fetch('/api/v1/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, name: name.trim() }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? 'Could not create the API key.');
        return;
      }

      const created = (await response.json()) as { apiKey: ApiKeySummary; plaintext: string };
      setPlaintext(created.plaintext);
      setName('');
      await refresh();
    });
  };

  const onRevoke = (keyId: string) => {
    setError(null);

    startTransition(async () => {
      const response = await fetch(
        `/api/v1/keys/${encodeURIComponent(keyId)}?projectId=${encodeURIComponent(projectId)}`,
        { method: 'DELETE' },
      );

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? 'Could not revoke the API key.');
        return;
      }

      await refresh();
    });
  };

  const onCopy = () => {
    if (!plaintext) return;
    void navigator.clipboard?.writeText(plaintext);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={onCreate} className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[220px]">
          <span className="mb-1 block text-xs font-medium text-slate-400">Key name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Production web app"
            className="w-full rounded-lg border border-surface-border bg-surface px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent"
          />
        </label>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-soft disabled:opacity-50"
        >
          {isPending ? 'Working…' : 'Create key'}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      ) : null}

      {plaintext ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">
            Copy this key now — it is shown only once
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="flex-1 break-all rounded bg-black/30 px-3 py-2 font-mono text-xs text-amber-100">
              {plaintext}
            </code>
            <button
              type="button"
              onClick={onCopy}
              className="rounded-lg border border-amber-400/40 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-400/10"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => setPlaintext(null)}
              className="rounded-lg px-3 py-2 text-xs text-amber-200/70 hover:text-amber-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-[11px] uppercase tracking-wide text-slate-500">
            <tr className="border-b border-surface-border">
              <th scope="col" className="py-2 pr-4 font-medium">
                Name
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Key
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Status
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Last used
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border/60">
            {keys.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-500">
                  No API keys yet. Create one to start sending events.
                </td>
              </tr>
            ) : (
              keys.map((key) => (
                <tr key={key.id}>
                  <td className="py-2 pr-4 text-slate-200">{key.name}</td>
                  <td className="py-2 pr-4 font-mono text-slate-400">{key.maskedKey}</td>
                  <td className="py-2 pr-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                        key.status === 'active'
                          ? 'bg-emerald-500/10 text-emerald-400'
                          : 'bg-slate-500/10 text-slate-500'
                      }`}
                    >
                      {key.status}
                    </span>
                  </td>
                  <td className="py-2 pr-4 text-slate-400">
                    {key.lastUsedAt ? formatRelativeTime(key.lastUsedAt) : 'never'}
                  </td>
                  <td className="py-2 text-right">
                    {key.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => onRevoke(key.id)}
                        disabled={isPending}
                        className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    ) : (
                      <span className="text-slate-600">revoked</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
