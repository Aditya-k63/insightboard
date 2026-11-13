import Link from 'next/link';
import { redirect } from 'next/navigation';

import { ApiKeyManager } from '@/components/keys/api-key-manager';
import { listApiKeys } from '@/lib/api-key-service';
import { prismaTenancyRepository } from '@/lib/repositories/tenancy-repository';
import { getCurrentSession } from '@/lib/session';
import { assertProjectAccess, AuthorizationError, NotFoundError } from '@/lib/tenancy';

export const dynamic = 'force-dynamic';

interface KeysPageProps {
  params: { projectId: string };
}

export default async function ApiKeysPage({ params }: KeysPageProps) {
  const session = await getCurrentSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  try {
    await assertProjectAccess(prismaTenancyRepository, session.user.id, params.projectId);
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) {
      redirect('/dashboard');
    }
    throw error;
  }

  const keys = await listApiKeys(session.user.id, params.projectId);

  return (
    <div className="space-y-8">
      <header>
        <Link
          href={`/dashboard/projects/${params.projectId}`}
          className="text-xs text-slate-500 transition-colors hover:text-slate-300"
        >
          ← Back to the dashboard
        </Link>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-100">API keys</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">
          Keys authenticate the event ingestion endpoint. The secret half is stored as a SHA-256
          digest, so it can only be read once - at creation time.
        </p>
      </header>

      <section className="rounded-xl border border-surface-border bg-surface-raised p-5 shadow-sm">
        <ApiKeyManager projectId={params.projectId} initialKeys={keys} />
      </section>

      <section className="rounded-xl border border-surface-border bg-surface-raised p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-100">Send your first events</h2>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-black/40 p-4 font-mono text-xs text-slate-300">
          {`curl -X POST http://localhost:3000/api/v1/events \\
  -H "Authorization: Bearer <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "events": [
      { "name": "page_view", "properties": { "path": "/pricing" }, "visitorId": "v-123" },
      { "name": "signup_completed", "visitorId": "v-123" }
    ]
  }'`}
        </pre>
      </section>
    </div>
  );
}
