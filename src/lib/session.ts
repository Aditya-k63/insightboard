import type { Session } from 'next-auth';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth';
import { UnauthorizedError } from '@/lib/tenancy';

export async function getCurrentSession(): Promise<Session | null> {
  return getServerSession(authOptions);
}

/**
 * Throws `UnauthorizedError` when there is no signed-in user. Route handlers
 * translate that into a 401 response.
 */
export async function requireSession(): Promise<Session> {
  const session = await getCurrentSession();

  if (!session?.user?.id) {
    throw new UnauthorizedError('Sign in to continue');
  }

  return session;
}
