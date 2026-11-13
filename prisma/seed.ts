import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

import { rollupProject } from '@/lib/rollup';

/**
 * Demo seed.
 *
 * Creates a workspace, a project, a demo user and roughly a month of
 * synthetic traffic, then builds the rollup tables so the dashboard has
 * data on the first request.
 *
 * The seed is idempotent: re-running it resets the demo project and rebuilds
 * the events from scratch.
 */

const prisma = new PrismaClient();

const DEMO_EMAIL = 'demo@insightboard.dev';
const DEMO_PASSWORD = 'demo1234';
const DEMO_WORKSPACE = { name: 'Acme Inc', slug: 'acme' };
const DEMO_PROJECT = { name: 'Alpha Web', slug: 'alpha-web' };

/**
 * The demo key is fixed on purpose so the README and the end-to-end tests can
 * use it. It is a throw-away credential for a seeded project only - the
 * secret half is still hashed before it is written to the database.
 */
const DEMO_KEY_PREFIX = 'ib_live_abcdef012345';
const DEMO_KEY_SECRET = createHash('sha256')
  .update('insightboard-demo-api-key')
  .digest('base64url');
export const DEMO_API_KEY = `${DEMO_KEY_PREFIX}_${DEMO_KEY_SECRET}`;

const DAYS_OF_HISTORY = 30;
const VISITOR_POOL_SIZE = 180;

/** Deterministic PRNG (mulberry32) so every seed produces the same data. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = createRandom(20260313);

function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) {
    throw new Error('Cannot pick from an empty list');
  }
  return item;
}

function randomInt(min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

const PATHS = ['/', '/pricing', '/docs', '/blog/scaling-postgres', '/login', '/settings'];
const BUTTONS = ['get_started', 'upgrade', 'invite_teammate', 'export_csv', 'close_banner'];
const FEATURES = ['dark_mode', 'export_csv', 'webhooks', 'saved_views'];
const ERROR_CODES = ['E_TIMEOUT', 'E_RATE_LIMIT', 'E_UNPROCESSABLE', 'E_INTERNAL'];

interface EventTemplate {
  name: string;
  weight: number;
  properties: () => Record<string, string | number | boolean | null>;
}

const EVENT_TEMPLATES: EventTemplate[] = [
  { name: 'page_view', weight: 42, properties: () => ({ path: pick(PATHS) }) },
  { name: 'button_click', weight: 16, properties: () => ({ label: pick(BUTTONS) }) },
  { name: 'feature_used', weight: 11, properties: () => ({ feature: pick(FEATURES) }) },
  { name: 'search_performed', weight: 9, properties: () => ({ query_length: randomInt(2, 24) }) },
  { name: 'signup_started', weight: 7, properties: () => ({ plan: pick(['free', 'pro']) }) },
  { name: 'signup_completed', weight: 5, properties: () => ({ plan: 'pro', revenue: 499 }) },
  {
    name: 'error_shown',
    weight: 6,
    properties: () => ({ error: true, code: pick(ERROR_CODES) }),
  },
  {
    name: 'api_error',
    weight: 4,
    properties: () => ({ error: true, status: pick([500, 502, 429]) }),
  },
];

const TOTAL_WEIGHT = EVENT_TEMPLATES.reduce((sum, template) => sum + template.weight, 0);

function pickTemplate(): EventTemplate {
  let cursor = random() * TOTAL_WEIGHT;

  for (const template of EVENT_TEMPLATES) {
    cursor -= template.weight;
    if (cursor <= 0) return template;
  }

  const fallback = EVENT_TEMPLATES[EVENT_TEMPLATES.length - 1];
  if (!fallback) throw new Error('Event template list is empty');
  return fallback;
}

/**
 * Traffic is not flat: business hours are busier, weekends are quieter and
 * there is a gentle upward trend over the month.
 */
function hourlyVolume(date: Date, hour: number): number {
  const dayOfWeek = date.getUTCDay();
  const weekendFactor = dayOfWeek === 0 || dayOfWeek === 6 ? 0.55 : 1;
  const businessHour = hour >= 9 && hour <= 18 ? 1.6 : hour >= 19 && hour <= 23 ? 0.7 : 0.35;
  const jitter = 0.7 + random() * 0.8;

  return Math.max(1, Math.round(14 * weekendFactor * businessHour * jitter));
}

async function main(): Promise<void> {
  console.log('Seeding InsightBoard demo data...');

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { name: 'Demo Analyst', passwordHash },
    create: { email: DEMO_EMAIL, name: 'Demo Analyst', passwordHash },
  });

  const workspace = await prisma.workspace.upsert({
    where: { slug: DEMO_WORKSPACE.slug },
    update: { name: DEMO_WORKSPACE.name },
    create: { name: DEMO_WORKSPACE.name, slug: DEMO_WORKSPACE.slug },
  });

  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
    update: { role: 'OWNER' },
    create: { workspaceId: workspace.id, userId: user.id, role: 'OWNER' },
  });

  const project = await prisma.project.upsert({
    where: {
      workspaceId_slug: { workspaceId: workspace.id, slug: DEMO_PROJECT.slug },
    },
    update: { name: DEMO_PROJECT.name, description: 'Seed project for the InsightBoard demo' },
    create: {
      workspaceId: workspace.id,
      name: DEMO_PROJECT.name,
      slug: DEMO_PROJECT.slug,
      description: 'Seed project for the InsightBoard demo',
    },
  });

  // The demo key is recreated on every seed so its hash always matches the
  // documented plaintext value.
  await prisma.apiKey.deleteMany({ where: { projectId: project.id, prefix: DEMO_KEY_PREFIX } });
  await prisma.apiKey.create({
    data: {
      projectId: project.id,
      name: 'Demo ingestion key',
      prefix: DEMO_KEY_PREFIX,
      secretHash: createHash('sha256').update(DEMO_KEY_SECRET).digest('hex'),
    },
  });

  await prisma.event.deleteMany({ where: { projectId: project.id } });
  await prisma.eventRollup.deleteMany({ where: { projectId: project.id } });
  await prisma.visitorRollup.deleteMany({ where: { projectId: project.id } });
  await prisma.rollupState.deleteMany({ where: { projectId: project.id } });

  const now = new Date();
  const start = new Date(now.getTime() - DAYS_OF_HISTORY * 24 * 60 * 60 * 1000);
  start.setUTCHours(0, 0, 0, 0);

  const rows: {
    projectId: string;
    name: string;
    properties: Record<string, string | number | boolean | null>;
    visitorId: string;
    sessionId: string;
    isError: boolean;
    timestamp: Date;
  }[] = [];

  for (let day = 0; day < DAYS_OF_HISTORY; day += 1) {
    const date = new Date(start.getTime() + day * 24 * 60 * 60 * 1000);
    const trend = 1 + (day / DAYS_OF_HISTORY) * 0.35;

    for (let hour = 0; hour < 24; hour += 1) {
      const timestamp = new Date(date.getTime());
      timestamp.setUTCHours(hour);

      if (timestamp.getTime() > now.getTime()) {
        continue;
      }

      const volume = Math.round(hourlyVolume(date, hour) * trend);

      for (let index = 0; index < volume; index += 1) {
        const template = pickTemplate();
        const properties = template.properties();
        const eventTime = new Date(
          timestamp.getTime() + randomInt(0, 59) * 60_000 + randomInt(0, 59) * 1000,
        );
        const visitorIndex = Math.floor(random() ** 1.8 * VISITOR_POOL_SIZE);

        rows.push({
          projectId: project.id,
          name: template.name,
          properties,
          visitorId: `v-${String(visitorIndex).padStart(4, '0')}`,
          sessionId: `s-${day}-${visitorIndex}-${randomInt(0, 3)}`,
          isError: Boolean(properties.error),
          timestamp: eventTime,
        });
      }
    }
  }

  const CHUNK = 500;
  for (let index = 0; index < rows.length; index += CHUNK) {
    await prisma.event.createMany({ data: rows.slice(index, index + CHUNK) });
  }

  console.log(`Inserted ${rows.length} events across ${DAYS_OF_HISTORY} days.`);

  for (const granularity of ['hour', 'day'] as const) {
    const result = await rollupProject(project.id, { granularity, through: now });
    console.log(
      `Rolled up ${result.granularity} granularity: ${result.eventsScanned} events -> ${result.eventRollups} rollups.`,
    );
  }

  console.log('\nDemo credentials');
  console.log('  email:    ', DEMO_EMAIL);
  console.log('  password: ', DEMO_PASSWORD);
  console.log('  api key:  ', DEMO_API_KEY);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
