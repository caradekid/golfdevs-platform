import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MESSAGES, pickLocale, translator } from '@/lib/i18n';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('languages', () => {
  it('uses the choice, then the browser, then English', () => {
    expect(pickLocale('gl', 'es-ES')).toBe('gl');
    expect(pickLocale(undefined, 'fr-FR, ca;q=0.8, en;q=0.5')).toBe('ca');
    expect(pickLocale('xx', 'de')).toBe('en');
    expect(translator('es')('{venue} is ready', { venue: 'Norte' })).toBe('Norte está listo');
  });

  it('every sentence written in the code has its three translations', () => {
    const missing = files('src').flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(?<![\w.])(?:t|new BookingError)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g)]
      .map((m) => (m[1] ?? m[2]).replace(/\\(.)/g, '$1'))
      .filter((key) => !MESSAGES[key]).map((key) => `${f}: ${key}`));
    expect(missing).toEqual([]);
  });

  it('translations keep the same {values}', () => {
    const broken = Object.entries(MESSAGES).filter(([en, all]) => all.some((x) => !x || names(x).join() !== names(en).join())).map(([en]) => en);
    expect(broken).toEqual([]);
  });
});
