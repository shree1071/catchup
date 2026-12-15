import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const repoRoot = process.cwd();

const scannedFiles = [
  'api/chat.js',
  'api/composio.js',
  'vite.config.ts',
  'src/services/groqService.ts',
  'src/services/workspaceConnectorService.ts',
  'src/services/zapierMcpService.ts',
  'src/config/siteConfig.ts',
];

function referencedEnvVars(): Set<string> {
  const vars = new Set<string>();
  for (const rel of scannedFiles) {
    const filePath = path.join(repoRoot, rel);
    if (!fs.existsSync(filePath)) continue;
    const src = fs.readFileSync(filePath, 'utf8');
    for (const match of src.matchAll(/\b(?:process\.env|import\.meta\.env)\.([A-Z_][A-Z0-9_]*)/g)) {
      vars.add(match[1]);
    }
    for (const match of src.matchAll(/\bVITE_[A-Z0-9_]+\b/g)) {
      vars.add(match[0]);
    }
  }
  return vars;
}

function documentedEnvVars(): Set<string> {
  const example = fs.readFileSync(path.join(repoRoot, '.env.example'), 'utf8');
  return new Set(
    [...example.matchAll(/^\s*([A-Z_][A-Z0-9_]*)=/gm)].map((m) => m[1])
  );
}

describe('.env.example completeness', () => {
  it('documents every env var referenced by api/, services/, and config', () => {
    const documented = documentedEnvVars();
    const missing = [...referencedEnvVars()].filter((name) => !documented.has(name));
    expect(missing).toEqual([]);
  });

  it('documents the server-side (non-VITE) keys Vercel functions require', () => {
    const documented = documentedEnvVars();
    expect(documented.has('GROQ_API_KEY')).toBe(true);
    expect(documented.has('COMPOSIO_API_KEY')).toBe(true);
  });
});
