import { z } from 'zod';

/**
 * Every external boundary (HTTP query strings, request bodies, SDK payloads)
 * is parsed here. Nothing reaches the database without passing a schema.
 */

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

const jsonPrimitiveSchema = z.union([
  z.string().max(2000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export const jsonValueSchema: z.ZodType<JsonValue, z.ZodTypeDef, JsonValue> = z.lazy(() =>
  z.union([jsonPrimitiveSchema, z.array(jsonValueSchema).max(100), z.record(jsonValueSchema)]),
);

export const jsonObjectSchema: z.ZodType<JsonObject, z.ZodTypeDef, JsonObject> =
  z.record(jsonValueSchema);

/** Upper bound on the serialised size of an event's properties. */
export const MAX_PROPERTIES_BYTES = 16 * 1024;

function isWithinSizeLimit(properties: JsonObject): boolean {
  return JSON.stringify(properties).length <= MAX_PROPERTIES_BYTES;
}

/** A single event as accepted by the ingestion API. */
export const incomingEventSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'event name must not be empty')
    .max(120, 'event name must be at most 120 characters'),
  properties: jsonObjectSchema.default({}).refine(isWithinSizeLimit, {
    message: `event properties must be smaller than ${MAX_PROPERTIES_BYTES} bytes`,
  }),
  timestamp: z.coerce.date().optional(),
  visitorId: z.string().trim().min(1).max(128).optional(),
  sessionId: z.string().trim().min(1).max(128).optional(),
});

export type IncomingEvent = z.infer<typeof incomingEventSchema>;

export const MAX_BATCH_SIZE = 1000;

/**
 * The shape of a batch. The elements are intentionally `unknown`: every event
 * is validated individually so that one malformed event does not reject the
 * whole batch.
 */
export const eventBatchSchema = z.object({
  events: z
    .array(z.unknown())
    .min(1, 'a batch must contain at least one event')
    .max(MAX_BATCH_SIZE, `a batch must contain at most ${MAX_BATCH_SIZE} events`),
});

export type EventBatch = z.infer<typeof eventBatchSchema>;

export const statsQuerySchema = z
  .object({
    projectId: z.string().min(1, 'projectId is required'),
    metric: z.enum(['requests', 'errors', 'unique_visitors', 'error_rate']).default('requests'),
    from: z.coerce.date(),
    to: z.coerce.date(),
    granularity: z.enum(['hour', 'day']).optional(),
  })
  .refine((value) => value.from.getTime() <= value.to.getTime(), {
    message: '`from` must be before or equal to `to`',
    path: ['from'],
  })
  .refine((value) => value.to.getTime() - value.from.getTime() <= MAX_RANGE_MS, {
    message: 'the requested range must not exceed 365 days',
    path: ['to'],
  });

export type StatsQuery = z.infer<typeof statsQuerySchema>;

export const MAX_RANGE_MS = 365 * 24 * 60 * 60 * 1000;

export const createApiKeySchema = z.object({
  projectId: z.string().min(1, 'projectId is required'),
  name: z
    .string()
    .trim()
    .min(2, 'key name must be at least 2 characters')
    .max(64, 'key name must be at most 64 characters'),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

const ERROR_TOKENS = new Set([
  'error',
  'errors',
  'errored',
  'exception',
  'failed',
  'failure',
  'fatal',
  'crash',
  'crashed',
]);

/**
 * Splits an event name into lowercase tokens on separators and camel case
 * boundaries, so `checkout_failed` and `ExceptionThrown` both yield a token
 * that can be matched against the error vocabulary.
 */
export function tokenizeEventName(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[^a-zA-Z0-9]+/)
    .filter((token) => token.length > 0)
    .map((token) => token.toLowerCase());
}

/**
 * An event counts towards the error rate when the producer explicitly flags
 * it (`properties.error`) or when the event name contains an error token. The
 * decision is made once at ingest and stored on the row so the aggregate
 * queries stay a simple index scan.
 */
export function classifyEvent(name: string, properties: JsonObject): boolean {
  const flagged = properties.error;
  if (typeof flagged === 'boolean') return flagged;
  if (typeof flagged === 'string' && flagged.length > 0) return true;

  return tokenizeEventName(name).some((token) => ERROR_TOKENS.has(token));
}
