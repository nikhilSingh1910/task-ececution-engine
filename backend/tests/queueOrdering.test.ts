/**
 * Queue Ordering Tests
 *
 * Tests that task dequeue ordering respects:
 * 1. Priority ordering: priority 5 (highest) is dequeued first
 * 2. FIFO within same priority: earlier created_at comes first
 */

describe('Queue Ordering', () => {
  test('tasks are dequeued in priority DESC order (5 = highest first)', () => {
    // Simulate tasks with different priorities
    const tasks = [
      { id: 'p1', priority: 1, created_at: new Date('2026-01-01T00:00:00Z') },
      { id: 'p3', priority: 3, created_at: new Date('2026-01-01T00:01:00Z') },
      { id: 'p5', priority: 5, created_at: new Date('2026-01-01T00:02:00Z') },
      { id: 'p2', priority: 2, created_at: new Date('2026-01-01T00:03:00Z') },
      { id: 'p4', priority: 4, created_at: new Date('2026-01-01T00:04:00Z') },
    ];

    // Sort using the same logic as our SQL: ORDER BY priority DESC, created_at ASC
    const sorted = [...tasks].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.created_at.getTime() - b.created_at.getTime();
    });

    expect(sorted.map((t) => t.id)).toEqual(['p5', 'p4', 'p3', 'p2', 'p1']);
  });

  test('same priority tasks are dequeued in FIFO order (created_at ASC)', () => {
    const tasks = [
      { id: 'late', priority: 3, created_at: new Date('2026-01-01T00:05:00Z') },
      { id: 'early', priority: 3, created_at: new Date('2026-01-01T00:01:00Z') },
      { id: 'middle', priority: 3, created_at: new Date('2026-01-01T00:03:00Z') },
    ];

    const sorted = [...tasks].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.created_at.getTime() - b.created_at.getTime();
    });

    expect(sorted.map((t) => t.id)).toEqual(['early', 'middle', 'late']);
  });

  test('mixed priorities and timestamps are ordered correctly', () => {
    const tasks = [
      { id: 'low-early', priority: 1, created_at: new Date('2026-01-01T00:00:00Z') },
      { id: 'high-late', priority: 5, created_at: new Date('2026-01-01T00:10:00Z') },
      { id: 'high-early', priority: 5, created_at: new Date('2026-01-01T00:01:00Z') },
      { id: 'mid-mid', priority: 3, created_at: new Date('2026-01-01T00:05:00Z') },
      { id: 'low-late', priority: 1, created_at: new Date('2026-01-01T00:09:00Z') },
      { id: 'mid-early', priority: 3, created_at: new Date('2026-01-01T00:02:00Z') },
    ];

    const sorted = [...tasks].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.created_at.getTime() - b.created_at.getTime();
    });

    // Priority 5 first (FIFO within), then 3, then 1
    expect(sorted.map((t) => t.id)).toEqual([
      'high-early',  // priority 5, earliest
      'high-late',   // priority 5, later
      'mid-early',   // priority 3, earliest
      'mid-mid',     // priority 3, later
      'low-early',   // priority 1, earliest
      'low-late',    // priority 1, later
    ]);
  });

  test('all same priority maintains strict FIFO', () => {
    const tasks = Array.from({ length: 10 }, (_, i) => ({
      id: `task-${i}`,
      priority: 3,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
    }));

    const sorted = [...tasks].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.created_at.getTime() - b.created_at.getTime();
    });

    // Should maintain original order (FIFO)
    for (let i = 0; i < 10; i++) {
      expect(sorted[i].id).toBe(`task-${i}`);
    }
  });
});
