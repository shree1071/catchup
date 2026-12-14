import { describe, it, expect } from 'vitest';
// @ts-ignore - serverless handler is plain ESM JS without type declarations
import handler from '../api/health.js';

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

describe('Health Check Endpoint (api/health.js)', () => {
  it('returns 200 ok for GET requests', async () => {
    const res = createMockRes();
    await handler({ method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('catchup-api');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('answers CORS preflight OPTIONS with 200', async () => {
    const res = createMockRes();
    await handler({ method: 'OPTIONS', headers: {} }, res);
    expect(res.statusCode).toBe(200);
  });

  it('rejects non-GET methods with 405', async () => {
    const res = createMockRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.statusCode).toBe(405);
    expect(res.body.success).toBe(false);
  });

  it('echoes allowed origins and nulls disallowed ones', async () => {
    const allowed = createMockRes();
    await handler({ method: 'GET', headers: { origin: 'http://localhost:5173' } }, allowed);
    expect(allowed.headers['Access-Control-Allow-Origin']).toBe('http://localhost:5173');

    const disallowed = createMockRes();
    await handler({ method: 'GET', headers: { origin: 'https://evil.example.com' } }, disallowed);
    expect(disallowed.headers['Access-Control-Allow-Origin']).toBe('null');
  });
});
