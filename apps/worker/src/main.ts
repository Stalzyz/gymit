import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { loadConfig } from '@gym-saas/config';
import { QUEUE_NAMES } from '@gym-saas/types';
import { hasTenantScope } from './job-contract';

function main(): void {
  const config = loadConfig();
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

  const domainEvents = new Queue(QUEUE_NAMES.domainEvents, { connection });
  const worker = new Worker(
    QUEUE_NAMES.domainEvents,
    async (job) => {
      if (!hasTenantScope(job.data)) {
        throw new Error('JOB_MISSING_ORGANIZATION');
      }
      // Phase 5 replaces this stub with the workflow trigger matcher.
      process.stdout.write(`[worker] ack ${job.name} for org ${job.data.organizationId}\n`);
    },
    { connection, concurrency: 5 },
  );

  worker.on('failed', (job, error) => {
    process.stderr.write(`[worker] job ${job?.id ?? 'unknown'} failed: ${error.message}\n`);
  });

  const shutdown = async (): Promise<void> => {
    await worker.close();
    await domainEvents.close();
    await connection.quit();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());

  process.stdout.write(`[worker] listening on ${QUEUE_NAMES.domainEvents}\n`);
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[worker] failed to start: ${String(error)}\n`);
  process.exit(1);
}
