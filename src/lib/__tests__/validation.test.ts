import { describe, expect, it } from 'vitest';

import {
  classifyEvent,
  eventBatchSchema,
  incomingEventSchema,
  statsQuerySchema,
  createApiKeySchema,
  MAX_BATCH_SIZE,
} from '@/lib/validation';

describe('incomingEventSchema', () => {
  it('accepts a minimal event and defaults the properties', () => {
    const result = incomingEventSchema.parse({ name: 'page_view' });

    expect(result.name).toBe('page_view');
    expect(result.properties).toEqual({});
    expect(result.timestamp).toBeUndefined();
  });

  it('trims the event name and rejects an empty one', () => {
    expect(incomingEventSchema.parse({ name: '  signup  ' }).name).toBe('signup');
    expect(incomingEventSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(incomingEventSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an event name that is too long', () => {
    const result = incomingEventSchema.safeParse({ name: 'x'.repeat(121) });

    expect(result.success).toBe(false);
  });

  it('coerces an ISO timestamp into a Date', () => {
    const result = incomingEventSchema.parse({
      name: 'click',
      timestamp: '2026-03-01T10:30:00.000Z',
    });

    expect(result.timestamp).toBeInstanceOf(Date);
    expect(result.timestamp?.toISOString()).toBe('2026-03-01T10:30:00.000Z');
  });

  it('rejects an unparseable timestamp', () => {
    expect(incomingEventSchema.safeParse({ name: 'click', timestamp: 'not-a-date' }).success).toBe(
      false,
    );
  });

  it('accepts nested property values but rejects non object properties', () => {
    const nested = incomingEventSchema.safeParse({
      name: 'checkout',
      properties: { cart: { items: 3, coupon: null }, premium: true },
    });
    expect(nested.success).toBe(true);

    expect(incomingEventSchema.safeParse({ name: 'checkout', properties: 'nope' }).success).toBe(
      false,
    );
  });

  it('rejects a visitor id that is too long', () => {
    expect(
      incomingEventSchema.safeParse({ name: 'click', visitorId: 'v'.repeat(129) }).success,
    ).toBe(false);
  });
});

describe('eventBatchSchema', () => {
  it('rejects an empty batch', () => {
    expect(eventBatchSchema.safeParse({ events: [] }).success).toBe(false);
  });

  it('rejects a batch that exceeds the maximum size', () => {
    const events = Array.from({ length: MAX_BATCH_SIZE + 1 }, () => ({ name: 'click' }));

    expect(eventBatchSchema.safeParse({ events }).success).toBe(false);
  });

  it('accepts a batch at the maximum size', () => {
    const events = Array.from({ length: MAX_BATCH_SIZE }, () => ({ name: 'click' }));

    expect(eventBatchSchema.safeParse({ events }).success).toBe(true);
  });

  it('only validates the envelope - the elements are checked one by one', () => {
    const result = eventBatchSchema.safeParse({ events: [{ name: 'click' }, { nonsense: true }] });

    expect(result.success).toBe(true);
    expect(incomingEventSchema.safeParse({ nonsense: true }).success).toBe(false);
  });
});

describe('statsQuerySchema', () => {
  it('applies the default metric', () => {
    const result = statsQuerySchema.parse({
      projectId: 'proj_1',
      from: '2026-03-01',
      to: '2026-03-08',
    });

    expect(result.metric).toBe('requests');
  });

  it('requires a project id', () => {
    expect(statsQuerySchema.safeParse({ from: '2026-03-01', to: '2026-03-08' }).success).toBe(
      false,
    );
  });

  it('rejects a range where from is after to', () => {
    const result = statsQuerySchema.safeParse({
      projectId: 'proj_1',
      from: '2026-03-08',
      to: '2026-03-01',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a range longer than a year', () => {
    const result = statsQuerySchema.safeParse({
      projectId: 'proj_1',
      from: '2024-01-01',
      to: '2026-03-01',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown metric', () => {
    const result = statsQuerySchema.safeParse({
      projectId: 'proj_1',
      metric: 'cpu_usage',
      from: '2026-03-01',
      to: '2026-03-08',
    });

    expect(result.success).toBe(false);
  });
});

describe('createApiKeySchema', () => {
  it('requires a project id and a name of at least two characters', () => {
    expect(createApiKeySchema.safeParse({ projectId: 'p', name: 'a' }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ name: 'production' }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ projectId: 'p', name: 'production' }).success).toBe(true);
  });
});

describe('classifyEvent', () => {
  it('treats an explicit error flag as an error', () => {
    expect(classifyEvent('anything', { error: true })).toBe(true);
    expect(classifyEvent('anything', { error: 'boom' })).toBe(true);
    expect(classifyEvent('anything', { error: false })).toBe(false);
  });

  it('falls back to the event name convention', () => {
    expect(classifyEvent('error_occurred', {})).toBe(true);
    expect(classifyEvent('ExceptionThrown', {})).toBe(true);
    expect(classifyEvent('checkout_failed', {})).toBe(true);
  });

  it('does not flag ordinary events', () => {
    expect(classifyEvent('page_view', { path: '/pricing' })).toBe(false);
    expect(classifyEvent('signup_completed', {})).toBe(false);
  });
});
