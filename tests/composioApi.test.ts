import { describe, it, expect } from 'vitest';
// @ts-ignore - serverless handler is plain ESM JS without type declarations
import handler from '../api/composio.js';

function createMockRes() {
  const res: any = {
    headers: {} as Record<string, string>,
    statusCode: 0,
    body: undefined as any,
    setHeader(key: string, value: string) {
      this.headers[key] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

let ipCounter = 0;
function mockReq(overrides: any = {}) {
  ipCounter += 1;
  return {
    method: 'POST',
    url: '/api/composio',
    headers: { host: 'localhost', 'x-forwarded-for': `10.1.0.${ipCounter}` },
    body: {},
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  };
}

describe('Composio API Validation (api/composio.js)', () => {
  it('answers CORS preflight OPTIONS with 200', async () => {
    const res = createMockRes();
    await handler(mockReq({ method: 'OPTIONS' }), res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Access-Control-Allow-Methods']).toContain('POST');
  });

  it('nulls CORS for disallowed origins while echoing allowed ones', async () => {
    const disallowed = createMockRes();
    await handler(
      mockReq({
        method: 'OPTIONS',
        headers: { host: 'localhost', origin: 'https://evil.example.com' },
      }),
      disallowed
    );
    expect(disallowed.headers['Access-Control-Allow-Origin']).toBe('null');

    const allowed = createMockRes();
    await handler(
      mockReq({
        method: 'OPTIONS',
        headers: { host: 'localhost', origin: 'http://localhost:5173' },
      }),
      allowed
    );
    expect(allowed.headers['Access-Control-Allow-Origin']).toBe('http://localhost:5173');
  });

  it('rejects oversized payloads (>10 KB) with 413 and rate-limit headers', async () => {
    const res = createMockRes();
    await handler(
      mockReq({ headers: { host: 'localhost', 'content-length': '20000' } }),
      res
    );
    expect(res.statusCode).toBe(413);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/too large/i);
    expect(res.headers['X-RateLimit-Limit']).toBe('60');
    expect(res.headers['X-RateLimit-Remaining']).toBeDefined();
  });

  it('rejects unsupported toolkits on the connect action with 400 before any upstream call', async () => {
    const res = createMockRes();
    await handler(
      mockReq({
        url: '/api/composio?action=connect',
        body: { toolkit: 'bogus-toolkit' },
      }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/Unsupported toolkit/);
    expect(res.body.error).toContain('slack');
  });
});
