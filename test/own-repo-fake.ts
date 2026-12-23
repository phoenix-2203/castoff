import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

export interface FakePull {
  number: number;
  title: string;
  body: string;
  branch: string;
  merged: boolean;
}

/** Our own repo, as the fake gh keeps it in a file. */
export interface OwnRepo {
  refs: Record<string, string>;
  /** Commit to its files. */
  commits: Record<string, Record<string, string>>;
  pulls: FakePull[];
}

/** What SonarQube says about the first commit, the second and so on. The last one goes for all later ones. */
export type SonarPlan = ('OK' | 'ERROR' | 'NONE' | 'OLD' | 'CHECK_FAILS' | 'TESTS_FAIL' | 'TESTS_RUN' | 'NO_TESTS' | 'TRY_RUNS' | 'ONLY_TRY')[];

const repoFile = (dir: string) => join(dir, 'own-repo.json');
const planFile = (dir: string) => join(dir, 'sonar-plan.json');

export function readOwnRepo(dir: string): OwnRepo {
  return JSON.parse(readFileSync(repoFile(dir), 'utf8')) as OwnRepo;
}

export function createOwnRepo(dir: string, plan: SonarPlan): void {
  if (existsSync(repoFile(dir))) return;
  writeFileSync(repoFile(dir), JSON.stringify({ refs: { main: 'c0' }, commits: { c0: {} }, pulls: [] } satisfies OwnRepo));
  writeFileSync(planFile(dir), JSON.stringify(plan));
}

const planFor = (dir: string, commit: string) => {
  const plan = JSON.parse(readFileSync(planFile(dir), 'utf8')) as SonarPlan;
  return plan[Number(commit.slice(1)) - 1] ?? plan.at(-1)!;
};

/**
 * Source for the fake gh. It answers calls about our own repo and ends, and lets the rest through. Needs `fs` and `step`.
 * Without the right to push, asking for that right is a step, and every write is refused as GitHub does it.
 */
export function ownRepoGh(dir: string, mayPush: boolean): string {
  return `
    const own = 'repos/phoenix-2203/castoff/';
    const mayPush = ${mayPush};
    if (process.argv[3] === own.slice(0, -1)) {
      const say = () => process.stdout.write(JSON.stringify({ permissions: { pull: true, push: mayPush } }));
      mayPush ? say() : await step('rights', say);
      process.exit(0);
    }
    if (!mayPush && process.argv[3].startsWith(own) && process.argv.includes('--method')) {
      await step('refused', () => console.error('gh: Not Found (HTTP 404)'));
      process.exit(1);
    }
    if (process.argv[3].startsWith(own)) {
      const path = decodeURIComponent(process.argv[3].slice(own.length));
      const args = process.argv;
      const method = args.includes('--method') ? args[args.indexOf('--method') + 1] : 'GET';
      const body = method === 'GET' ? null : JSON.parse(fs.readFileSync(0, 'utf8'));
      const load = () => JSON.parse(fs.readFileSync(${JSON.stringify(repoFile(dir))}, 'utf8'));
      const save = (repo) => fs.writeFileSync(${JSON.stringify(repoFile(dir))}, JSON.stringify(repo));
      const answer = (value) => { process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); process.exit(0); };
      const missing = () => { console.error('gh: Not Found (HTTP 404)'); process.exit(1); };
      const pullJson = (repo, pull) => ({ number: pull.number, html_url: 'https://github.com/phoenix-2203/castoff/pull/' + pull.number, merged: pull.merged, head: { sha: repo.refs[pull.branch] } });
      const repo = load();
      let match;
      if (method === 'GET' && (match = /^git\\/ref\\/heads\\/(.+)$/.exec(path))) {
        repo.refs[match[1]] === undefined ? missing() : answer({ object: { sha: repo.refs[match[1]] } });
      } else if (method === 'GET' && (match = /^git\\/commits\\/(.+)$/.exec(path))) {
        answer({ tree: { sha: 'tree-' + match[1] } });
      } else if (method === 'GET' && (match = /^contents\\/(.+)\\?ref=(.+)$/.exec(path))) {
        const content = repo.commits[match[2]][match[1]];
        content === undefined ? missing() : answer(content);
      } else if (method === 'GET' && (match = /^pulls\\?head=phoenix-2203:(.+)&state=all$/.exec(path))) {
        answer(repo.pulls.filter((pull) => pull.branch === match[1]).map((pull) => pullJson(repo, pull)));
      } else if (method === 'GET' && (match = /^pulls\\/(\\d+)$/.exec(path))) {
        answer(pullJson(repo, repo.pulls[Number(match[1]) - 1]));
      } else if (method === 'GET' && (match = /^commits\\/(.+)\\/check-runs/.exec(path))) {
        const plan = JSON.parse(fs.readFileSync(${JSON.stringify(planFile(dir))}, 'utf8'));
        const says = plan[Number(match[1].slice(1)) - 1] ?? plan.at(-1);
        const checkRun = (id, name, conclusion) => ({ app: { id }, name, status: conclusion === null ? 'in_progress' : 'completed', conclusion, head_sha: match[1] });
        const tries = { TRY_RUNS: [checkRun(15368, 'try-patch', null), checkRun(15368, 'try-patch', 'failure')], ONLY_TRY: [checkRun(15368, 'try-patch', 'success')] }[says] ?? [];
        const tests = says === 'NO_TESTS' || says === 'ONLY_TRY' ? [] : [checkRun(15368, 'check', { TESTS_FAIL: 'failure', TESTS_RUN: null }[says] === undefined ? 'success' : { TESTS_FAIL: 'failure', TESTS_RUN: null }[says])];
        const sonar = says === 'NONE' ? [] : [checkRun(12526, 'SonarCloud Code Analysis', ['ERROR', 'CHECK_FAILS'].includes(says) ? 'failure' : 'success')];
        answer({ check_runs: [...tries, ...tests, ...sonar] });
      } else if (path === 'git/trees') {
        const files = { ...repo.commits[body.base_tree.slice(5)] };
        for (const { path, content } of body.tree) files[path] = content;
        answer({ sha: JSON.stringify(files) });
      } else if (path === 'git/commits') {
        const sha = 'c' + Object.keys(repo.commits).length;
        repo.commits[sha] = JSON.parse(body.tree);
        save(repo);
        answer({ sha });
      } else if (path === 'git/refs') {
        await step('branch', () => { repo.refs[body.ref.slice(11)] = body.sha; save(repo); });
        answer({});
      } else if (method === 'PATCH' && (match = /^git\\/refs\\/heads\\/(.+)$/.exec(path))) {
        await step('push', () => { repo.refs[match[1]] = body.sha; save(repo); });
        answer({});
      } else if (path === 'pulls') {
        const pull = { number: repo.pulls.length + 1, title: body.title, body: body.body, branch: body.head, merged: false };
        await step('pull', () => { repo.pulls.push(pull); save(repo); });
        answer(pullJson(repo, pull));
      } else if ((match = /^pulls\\/(\\d+)\\/merge$/.exec(path))) {
        const pull = repo.pulls[Number(match[1]) - 1];
        if (repo.refs[pull.branch] !== body.sha) { console.error('gh: Head branch was modified (HTTP 409)'); process.exit(1); }
        await step('merge', () => { pull.merged = true; repo.refs.main = body.sha; save(repo); });
        answer({ merged: true });
      }
      console.error('fake gh does not know ' + method + ' ' + path);
      process.exit(1);
    }`;
}

export interface FakeSonar {
  url: string;
  close(): Promise<void>;
}

/** A fake SonarQube Cloud that reads what the fake gh saved. */
export async function startSonar(dir: string): Promise<FakeSonar> {
  const server = createServer((request, response) => {
    const url = new URL(request.url!, 'http://sonar');
    const { refs, pulls } = readOwnRepo(dir);
    const answers: Record<string, () => unknown> = {
      '/api/project_pull_requests/list': () => ({
        pullRequests: pulls.flatMap(({ number, branch }) => {
          const sha = refs[branch]!;
          const says = planFor(dir, sha);
          if (says === 'NONE') return [];
          const status = { qualityGateStatus: says === 'ERROR' ? 'ERROR' : 'OK' };
          return [{ key: String(number), commit: { sha: says === 'OLD' ? 'c999' : sha }, status }];
        }),
      }),
      '/api/qualitygates/project_status': () => ({
        projectStatus: {
          conditions: [
            { status: 'OK', metricKey: 'new_security_rating', actualValue: '1', errorThreshold: '1' },
            { status: 'ERROR', metricKey: 'new_duplicated_lines_density', actualValue: '12.5', errorThreshold: '3' },
          ],
        },
      }),
      '/api/issues/search': () => ({
        issues: [{ rule: 'javascript:S1', component: 'phoenix-2203_castoff:probes/n/probe.mjs', line: 3, message: 'Fix this.' }],
      }),
      '/api/hotspots/search': () => ({ hotspots: [] }),
    };
    const answer = answers[url.pathname];
    response.statusCode = answer === undefined ? 404 : 200;
    response.end(JSON.stringify(answer?.() ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
