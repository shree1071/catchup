import { describe, it, expect } from 'vitest';
// @ts-ignore - serverless handler is plain ESM JS without type declarations
import handler from '../api/chat.js';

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

function mockReq(overrides: any = {}) {
  return {
    method: 'POST',
    headers: { 'x-forwarded-for': '10.0.0.1' },
    body: { messages: [{ role: 'user', content: 'hi' }] },
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  };
}

describe('Chat API Validation (api/chat.js)', () => {
  it('answers CORS preflight OPTIONS with 200', async () => {
    const res = createMockRes();
    await handler(mockReq({ method: 'OPTIONS' }), res);
    expect(res.statusCode).toBe(200);
  });

  it('rejects non-POST methods with 405', async () => {
    const res = createMockRes();
    await handler(mockReq({ method: 'GET' }), res);
    expect(res.statusCode).toBe(405);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/POST/);
  });

  it('rejects empty or missing messages with 400', async () => {
    const emptyRes = createMockRes();
    await handler(mockReq({ body: { messages: [] } }), emptyRes);
    expect(emptyRes.statusCode).toBe(400);

    const missingRes = createMockRes();
    await handler(mockReq({ body: {} }), missingRes);
    expect(missingRes.statusCode).toBe(400);
  });

  it('rejects non-array messages with 400', async () => {
    const res = createMockRes();
    await handler(mockReq({ body: { messages: 'not-an-array' } }), res);
    expect(res.statusCode).toBe(400);
  });

  it('rejects oversized payloads (>64 KB) with 413 before inference', async () => {
    const res = createMockRes();
    await handler(
      mockReq({ headers: { 'x-forwarded-for': '10.0.0.2', 'content-length': '70000' } }),
      res
    );
    expect(res.statusCode).toBe(413);
    expect(res.body.error).toMatch(/64 KB/);
  });

  it('advertises rate-limit headers on POST responses', async () => {
    const res = createMockRes();
    await handler(
      mockReq({
        headers: { 'x-forwarded-for': '10.0.0.3' },
        body: { messages: [] },
      }),
      res
    );
    expect(res.headers['X-RateLimit-Limit']).toBe('30');
    expect(res.headers['X-RateLimit-Remaining']).toBeDefined();
  });

  it('echoes allowed origins and nulls disallowed ones', async () => {
    const allowed = createMockRes();
    await handler(
      mockReq({ headers: { 'x-forwarded-for': '10.0.0.4', origin: 'https://catchup.vercel.app' } }),
      allowed
    );
    expect(allowed.headers['Access-Control-Allow-Origin']).toBe('https://catchup.vercel.app');

    const disallowed = createMockRes();
    await handler(
      mockReq({ headers: { 'x-forwarded-for': '10.0.0.5', origin: 'https://evil.example.com' } }),
      disallowed
    );
    expect(disallowed.headers['Access-Control-Allow-Origin']).toBe('null');
  });
});
