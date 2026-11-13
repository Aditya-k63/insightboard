import { z } from 'zod';

/**
 * Server environment contract.
 *
 * Validation is intentionally lazy: `next build` evaluates route modules at
 * build time and must not fail because a runtime secret is missing. The schema
 * is only enforced when a request actually needs the value.
 */

const serverEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((value) => value.startsWith('postgres'), {
      message: 'DATABASE_URL must be a PostgreSQL connection string',
    }),
  NEXTAUTH_URL: z.string().url().default('http://localhost:3000'),
  NEXTAUTH_SECRET: z.string().min(16, 'NEXTAUTH_SECRET must be at least 16 characters'),
  GITHUB_ID: z.string().optional(),
  GITHUB_SECRET: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export type EnvCheck = { ok: true } | { ok: false; message: string };

let cached: ServerEnv | null = null;

function readRawEnv(): Record<string, unknown> {
  return {
    DATABASE_URL: process.env.DATABASE_URL,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
    GITHUB_ID: process.env.GITHUB_ID,
    GITHUB_SECRET: process.env.GITHUB_SECRET,
    NODE_ENV: process.env.NODE_ENV,
  };
}

/**
 * Non throwing variant, used by the health endpoint to report which variable
 * is missing instead of just "unhealthy".
 */
export function checkServerEnv(): EnvCheck {
  const parsed = serverEnvSchema.safeParse(readRawEnv());

  if (parsed.success) {
    return { ok: true };
  }

  return {
    ok: false,
    message: parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; '),
  };
}

export function getServerEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = serverEnvSchema.safeParse(readRawEnv());

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment: ${details}`);
  }

  cached = parsed.data;
  return cached;
}

/**
 * GitHub OAuth is optional so the app still boots (credentials login works)
 * on a fresh clone where the developer has not created an OAuth app yet.
 */
export function isGitHubAuthEnabled(): boolean {
  return Boolean(process.env.GITHUB_ID && process.env.GITHUB_SECRET);
}
