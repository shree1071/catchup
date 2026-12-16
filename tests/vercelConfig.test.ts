import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const vercelConfigPath = path.resolve(process.cwd(), 'vercel.json');
const config = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf8'));

function headersFor(source: string) {
  const entry = (config.headers ?? []).find((h: any) => h.source === source);
  expect(entry, `headers block for ${source}`).toBeDefined();
  return Object.fromEntries(entry.headers.map((h: any) => [h.key, h.value]));
}

describe('Vercel Deployment Configuration (vercel.json)', () => {
  it('applies the enterprise security header set globally', () => {
    const headers = headersFor('/(.*)');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Strict-Transport-Security']).toContain('max-age=63072000');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });

  it('locks down CSP and permissions in the global policy', () => {
    const headers = headersFor('/(.*)');
    expect(headers['Content-Security-Policy']).toContain("default-src 'self'");
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['Permissions-Policy']).toContain('camera=()');
    expect(headers['Permissions-Policy']).toContain('microphone=()');
    expect(headers['Permissions-Policy']).toContain('geolocation=()');
  });

  it('serves hashed assets with long-lived immutable caching', () => {
    const headers = headersFor('/assets/(.*)');
    expect(headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
  });

  it('falls back to index.html for SPA routes but never rewrites /api/*', () => {
    expect(Array.isArray(config.rewrites)).toBe(true);
    const fallback = config.rewrites.find((r: any) => r.destination === '/index.html');
    expect(fallback).toBeDefined();
    expect(fallback.source).toContain('(?!api/)');
  });

  it('ships serverless route files for the /api/* paths the rewrite excludes', () => {
    for (const routeFile of ['chat.js', 'composio.js']) {
      const routePath = path.resolve(process.cwd(), 'api', routeFile);
      expect(fs.existsSync(routePath), `api/${routeFile}`).toBe(true);
    }
  });
});
