import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runProbe } from '../src/judge.ts';
import { decideVerdict } from '../src/verdict.ts';
import type { IssueFacts } from '../src/verdict.ts';

// The "Known real case" in SPEC.md: jsdom/jsdom#3029, closed as completed.
const facts: IssueFacts = {
  link: 'workaround',
  kind: 'issue',
  state: 'closed',
  stateReason: 'completed',
  merged: false,
  cannotTest: null,
};

// jsdom 31.0.1 drops the focus a moment after the change, so the probe waits before it looks.
const probe = `import { JSDOM } from 'jsdom';

const { document } = new JSDOM('<button>Save</button>').window;
const button = document.querySelector('button');

button.focus();
if (document.activeElement !== button) {
  console.log('the button never got focus');
  process.exit(2);
}

button.disabled = true;
console.log('focused right after disabling:', document.activeElement === button);
await new Promise((resolve) => setTimeout(resolve, 1000));
const focused = document.activeElement === button;
console.log('focused 1 second later:', focused);
process.exit(focused ? 1 : 0);
`;

const skip = process.env['CASTOFF_LIVE'] === '1' ? false : 'needs the network, set CASTOFF_LIVE=1';

test('live: the known real case is healed', { skip }, async (t) => {
  const old = await runProbe({ packageName: 'jsdom', version: '30.1.3', probe });
  const current = await runProbe({ packageName: 'jsdom', version: '31.0.1', probe });
  for (const [version, runs] of [['30.1.3', old], ['31.0.1', current]] as const) {
    for (const { exitCode, output } of runs) {
      t.diagnostic(`jsdom ${version} exit ${exitCode}: ${output.trim().replaceAll('\n', ', ')}`);
    }
  }

  const tested = [['30.1.3', old] as const, ['31.0.1', current] as const].map(([version, runs]) => ({
    ...{ version, install: 'normal' as const, problem: null, exitCodes: runs.map((run) => run.exitCode) },
  }));
  const decision = decideVerdict(facts, tested, '31.0.1');
  t.diagnostic(`verdict: ${decision.verdict} (${decision.reason})`);
  assert.equal(decision.verdict, 'healed');
});
