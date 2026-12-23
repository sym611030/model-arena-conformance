import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test('public assets contain no API key assignments or private credential literals', async () => {
  const files = ['public/index.html', 'public/arena.js', 'public/arena.css', 'public/conformance-preview.html'];
  for (const file of files) {
    const text = await readFile(resolve(file), 'utf8');
    assert.doesNotMatch(text, /(?:sk|pk)-[A-Za-z0-9]{20,}/, file);
    assert.doesNotMatch(text, /api[_-]?key\s*[:=]\s*["'][^"']+["']/i, file);
  }
});
