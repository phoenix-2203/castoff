import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

export interface FakeRegistry {
  url: string;
  /** Authorization headers npm sent. */
  authorizations: string[];
  close(): Promise<void>;
}

/** A local npm registry with one package. `versions` maps each version to its index.js. */
export async function startRegistry(
  workDir: string,
  name: string,
  versions: Record<string, string>,
): Promise<FakeRegistry> {
  const tarballs = new Map<string, Buffer>();
  for (const [version, source] of Object.entries(versions)) {
    const dir = join(workDir, version, 'package');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.js'), source);
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest(name, version)));
    const file = join(workDir, `${version}.tgz`);
    execFileSync('tar', ['-czf', file, '-C', join(workDir, version), 'package']);
    tarballs.set(`/${version}.tgz`, readFileSync(file));
  }

  const authorizations: string[] = [];
  let url = '';
  const server = createServer((request, response) => {
    if (request.headers.authorization !== undefined) authorizations.push(request.headers.authorization);
    const tarball = tarballs.get(request.url ?? '');
    if (tarball !== undefined) {
      response.end(tarball);
    } else if (request.url === `/${name}`) {
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          name,
          'dist-tags': {},
          versions: Object.fromEntries(
            Object.keys(versions).map((version) => {
              const integrity = createHash('sha512').update(tarballs.get(`/${version}.tgz`)!).digest('base64');
              const dist = { tarball: `${url}${version}.tgz`, integrity: `sha512-${integrity}` };
              return [version, { ...manifest(name, version), hasInstallScript: true, dist }];
            }),
          ),
        }),
      );
    } else {
      response.statusCode = 404;
      response.end('{}');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

  return {
    url,
    authorizations,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function manifest(name: string, version: string) {
  return {
    name,
    version,
    main: 'index.js',
    scripts: { postinstall: 'node -e "require(\'fs\').writeFileSync(\'script-ran\', \'\')"' },
  };
}
