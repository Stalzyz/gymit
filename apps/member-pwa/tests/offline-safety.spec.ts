import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const files: string[] = [];

function collect(directory: string): void {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) collect(path);
    else if (/\.(ts|tsx|js)$/.test(path)) files.push(path);
  }
}

collect(join(root, 'app'));
collect(join(root, 'lib'));
collect(join(root, 'public'));

describe('member PWA offline safety', () => {
  it('never writes member data to device storage', () => {
    const forbidden = ['localStorage', 'sessionStorage', 'indexedDB'];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const token of forbidden) {
        expect(source, `${file} must not use ${token}`).not.toContain(token);
      }
    }
  });

  it('caches only the app shell and never API or auth responses', () => {
    const sw = readFileSync(join(root, 'public/sw.js'), 'utf8');
    expect(sw).toContain("url.pathname === '/'");
    expect(sw).toContain("url.pathname === '/offline'");
    expect(sw).not.toContain("'/api/'");
    expect(sw).not.toContain('member/auth');
    expect(sw).not.toContain("credentials: 'include'");
    expect(sw).not.toContain('withCredentials');
  });
});
