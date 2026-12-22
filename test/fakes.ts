import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, delimiter, join } from 'node:path';

/** Writes fake programs, each a Node ES module, and returns a PATH that finds them before the real ones. */
export function installFakes(binDir: string, programs: Record<string, string>): string {
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'package.json'), '{"type":"module"}');
  for (const [name, source] of Object.entries(programs)) {
    const file = join(binDir, name);
    writeFileSync(file, `#!${process.execPath}\n${source}`);
    chmodSync(file, 0o755);
  }
  return [binDir, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter);
}

/** A fake `gh api` that answers from a map of path to response. Strings are sent as they are, the rest as JSON. */
export function fakeGh(responses: Record<string, unknown>): string {
  return `
    const responses = ${JSON.stringify(responses)};
    const path = process.argv[3];
    if (!Object.hasOwn(responses, path)) {
      console.error('gh: Not Found (HTTP 404)');
      process.exit(1);
    }
    const response = responses[path];
    process.stdout.write(typeof response === 'string' ? response : JSON.stringify(response));
  `;
}
