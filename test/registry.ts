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

/**
 * A local npm registry. `packages` maps each name to its versions, and each version to its index.js.
 * `peers` maps `name@version` to the peer dependencies of that version.
 */
export async function startRegistry(
  workDir: string,
  packages: Record<string, Record<string, string>>,
  peers: Record<string, Record<string, string>> = {},
): Promise<FakeRegistry> {
  const manifest = (name: string, version: string) => ({
    name,
    version,
    main: 'index.js',
    scripts: { postinstall: 'node -e "require(\'fs\').writeFileSync(\'script-ran\', \'\')"' },
    peerDependencies: peers[`${name}@${version}`] ?? {},
  });
  const tarballs = new Map<string, Buffer>();
  for (const [name, versions] of Object.entries(packages)) {
    for (const [version, source] of Object.entries(versions)) {
      const dir = join(workDir, name, version, 'package');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'index.js'), source);
      writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest(name, version)));
      const file = join(workDir, name, `${version}.tgz`);
      execFileSync('/usr/bin/tar', ['-czf', file, '-C', join(workDir, name, version), 'package']);
      tarballs.set(`/${name}/${version}.tgz`, readFileSync(file));
    }
  }

  const authorizations: string[] = [];
  let url = '';
  const describePackage = (name: string, versions: Record<string, string>) => ({
    name,
    'dist-tags': {},
    versions: Object.fromEntries(
      Object.keys(versions).map((version) => {
        const path = `/${name}/${version}.tgz`;
        const integrity = createHash('sha512').update(tarballs.get(path)!).digest('base64');
        const dist = { tarball: new URL(path, url).href, integrity: `sha512-${integrity}` };
        return [version, { ...manifest(name, version), hasInstallScript: true, dist }];
      }),
    ),
  });
  const server = createServer((request, response) => {
    if (request.headers.authorization !== undefined) authorizations.push(request.headers.authorization);
    const path = request.url ?? '';
    const tarball = tarballs.get(path);
    const versions = packages[path.slice(1)];
    if (tarball !== undefined) {
      response.end(tarball);
    } else if (versions !== undefined) {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(describePackage(path.slice(1), versions)));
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
