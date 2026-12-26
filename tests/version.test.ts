import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('version', () => {
  it('is described in the changelog', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(readFileSync('CHANGELOG.md', 'utf8')).toContain(`## ${version}\n`);
  });
});
