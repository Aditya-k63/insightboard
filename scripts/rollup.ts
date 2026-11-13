import { PrismaClient } from '@prisma/client';

import { rollupProject } from '@/lib/rollup';

/**
 * Rolls up every project for both granularities.
 *
 * In production this is the job a scheduler would run (cron, a Kubernetes
 * CronJob or a GitHub Action). The dashboard also refreshes the rollups
 * lazily, so the job is an optimisation rather than a hard requirement.
 */

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const projects = await prisma.project.findMany({
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  if (projects.length === 0) {
    console.log('No projects to roll up.');
    return;
  }

  for (const project of projects) {
    for (const granularity of ['hour', 'day'] as const) {
      const result = await rollupProject(project.id, { granularity });
      console.log(
        `${project.name} (${granularity}): scanned ${result.eventsScanned} events -> ${result.eventRollups} rollups`,
      );
    }
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
