import { readFile } from 'node:fs/promises';
import { encodeCode128B } from './code128.ts';

const file = process.argv[2];
if (!file) {
  console.error('usage: node backend/document-code-cli.ts <fixture.json>');
  process.exitCode = 1;
} else {
  const fixture = JSON.parse(await readFile(file, 'utf8')) as { value?: unknown };
  const result = encodeCode128B(String(fixture.value ?? ''));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 2;
}