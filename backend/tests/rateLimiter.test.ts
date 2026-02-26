/**
 * Rate Limiter Tests
 *
 * Tests the in-memory sliding window rate limiter to ensure:
 * 1. Requests within the limit are allowed
 * 2. Requests exceeding the limit are rejected
 * 3. Window expiration allows new requests
 */

// Test the in-memory rate limiter directly
import { checkRateLimitMemory, clientWindows } from '../src/middleware/rateLimiter';

// Override config for testing
jest.mock('../src/config', () => ({
  config: {
    RATE_LIMIT_MAX: 10,
    RATE_LIMIT_WINDOW_MS: 60000,
  },
}));

// Mock Redis as unavailable
jest.mock('../src/services/redis', () => ({
  getRedis: () => null,
}));

describe('Rate Limiter (in-memory)', () => {
  beforeEach(() => {
    clientWindows.clear();
  });

  test('allows requests within the limit', () => {
    for (let i = 0; i < 10; i++) {
      const result = checkRateLimitMemory('client-test');
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(10 - (i + 1));
    }
  });

  test('rejects the 11th request within the window', () => {
    // Use up all 10 requests
    for (let i = 0; i < 10; i++) {
      checkRateLimitMemory('client-test');
    }

    // 11th should be rejected
    const result = checkRateLimitMemory('client-test');
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  test('different clients have independent limits', () => {
    // Use up client-A's limit
    for (let i = 0; i < 10; i++) {
      checkRateLimitMemory('client-A');
    }

    // client-B should still be allowed
    const result = checkRateLimitMemory('client-B');
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(9);
  });

  test('requests are allowed again after the window expires', () => {
    const now = Date.now();

    // Manually set timestamps in the past (beyond the window)
    const oldTimestamps = Array.from({ length: 10 }, (_, i) => now - 61000 - i * 100);
    clientWindows.set('client-test', oldTimestamps);

    // Now a new request should be allowed (old timestamps are pruned)
    const result = checkRateLimitMemory('client-test');
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(9); // 10 - 1 (the new request)
  });

  test('partially expired window allows some requests', () => {
    const now = Date.now();

    // 5 requests from 30s ago (within window), 5 from 70s ago (expired)
    const timestamps = [
      ...Array.from({ length: 5 }, () => now - 30000), // within window
      ...Array.from({ length: 5 }, () => now - 70000), // expired
    ];
    clientWindows.set('client-test', timestamps);

    // Should allow 5 more requests (10 - 5 active)
    const result = checkRateLimitMemory('client-test');
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4); // 10 - 5 active - 1 new = 4 remaining
  });
});
