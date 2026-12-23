import { spawn } from 'node:child_process';

export interface RunOptions {
  cwd: string;
  /** The whole environment of the child. Nothing of ours is added. */
  env: Record<string, string>;
  timeoutMs: number;
  /** Written to stdin, which is otherwise empty. */
  stdin?: string;
  /** Kills the child and rejects. */
  signal?: AbortSignal | undefined;
  /** Characters kept of each output. */
  maxOutput?: number;
  /** `latin1` gives one character for each byte, for output that is not text. */
  encoding?: 'utf8' | 'latin1';
}

export interface RunResult {
  /** Null when the child was killed, such as on a timeout. */
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  /** stdout and stderr together, in the order they arrived. */
  output: string;
}

export function run(command: string, args: readonly string[], options: RunOptions): Promise<RunResult> {
  const { cwd, env, timeoutMs, stdin = '', signal, maxOutput = 20_000, encoding = 'utf8' } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, signal, killSignal: 'SIGKILL', stdio: 'pipe' });
    let stdout = '';
    let stderr = '';
    let output = '';
    let timedOut = false;
    child.stdout.setEncoding(encoding).on('data', (chunk: string) => {
      stdout = (stdout + chunk).slice(0, maxOutput);
      output = (output + chunk).slice(0, maxOutput);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(0, maxOutput);
      output = (output + chunk).slice(0, maxOutput);
    });
    // A child that exits without reading its input is not an error of ours.
    child.stdin.on('error', () => {});
    child.stdin.end(stdin);

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(signal?.aborted ? signal.reason : error);
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, timedOut, stdout, stderr, output });
    });
  });
}
