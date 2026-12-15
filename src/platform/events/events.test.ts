import { describe, expect, it } from 'vitest';
import type { AcademicYearId } from '@/shared/contracts';
import { createLogger } from '../logging';
import { createInMemoryEventBus } from './index';

const year = '00000000-0000-4000-8000-0000000000bb' as AcademicYearId;

describe('in-memory event bus', () => {
  it('delivers events to subscribers of that type only', async () => {
    const bus = createInMemoryEventBus();
    const seen: string[] = [];
    bus.subscribe('year.archived', (e) => {
      seen.push(`a:${e.academicYearId}`);
      return Promise.resolve();
    });
    bus.subscribe('event.created', () => {
      seen.push('wrong');
      return Promise.resolve();
    });
    await bus.publish({ type: 'year.archived', academicYearId: year });
    expect(seen).toEqual([`a:${year}`]);
  });

  it('isolates failing handlers: publish never throws and other handlers still run', async () => {
    const lines: string[] = [];
    const bus = createInMemoryEventBus(createLogger({ sink: (l) => lines.push(l) }));
    let second = false;
    bus.subscribe('year.archived', () => Promise.reject(new Error('handler blew up')));
    bus.subscribe('year.archived', () => {
      second = true;
      return Promise.resolve();
    });
    await bus.publish({ type: 'year.archived', academicYearId: year });
    expect(second).toBe(true);
    expect(lines).toHaveLength(1);
  });
});
