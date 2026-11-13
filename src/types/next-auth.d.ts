import type { DefaultSession } from 'next-auth';

/**
 * The session always carries the user id so the service layer can resolve
 * workspace membership without an extra lookup.
 */
declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
    } & DefaultSession['user'];
  }

  interface User {
    id: string;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    userId?: string;
  }
}
