import { spawn, spawnSync } from 'node:child_process';

// Runs the commands of a stranger's project in a job on GitHub. The job has no packages, so nothing here may need one.

export interface Ended {
  /** Null when it was killed. */
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export interface CommandOptions {
  cwd: string;
  limitMs: number;
  env?: Record<string, string>;
  stdin?: string;
  /** Only getting the project and its packages needs the network. */
  hasNetwork?: boolean;
}

export interface MachineOptions {
  /**
   * The user that all of the project's code runs as. It cannot read the memory or change the files of the job, which
   * could otherwise fake the result. Null runs everything as ourselves, which only the tests do.
   */
  user: string | null;
  /** A folder of that user. */
  home: string;
  path: string;
  /** No command runs after this time. */
  deadline: number;
}

const MAX_OUTPUT = 30_000_000;
const LOOPBACK = '/usr/sbin/ip link set lo up && exec "$@"';

/** The command as another user, with nothing of our environment. Without the network it has only the machine itself. */
export function asUser(
  command: readonly string[],
  { user, cwd, env, hasNetwork }: { user: string; cwd: string; env: Record<string, string>; hasNetwork: boolean },
): string[] {
  const variables = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  const inner = ['/usr/bin/sudo', '-n', '-u', user, '--', '/usr/bin/env', '-i', `--chdir=${cwd}`, ...variables, ...command];
  if (hasNetwork) return inner;
  return ['/usr/bin/sudo', '-n', '--', '/usr/bin/unshare', '--net', '--', '/bin/sh', '-c', LOOPBACK, 'sh', ...inner];
}

export class Machine {
  readonly home: string;
  readonly #user: string | null;
  readonly #deadline: number;
  #path: string;

  constructor({ user, home, path, deadline }: MachineOptions) {
    this.home = home;
    this.#user = user;
    this.#path = path;
    this.#deadline = deadline;
  }

  get timeLeftMs(): number {
    return Math.max(0, this.#deadline - Date.now());
  }

  addToPath(dir: string): void {
    this.#path = `${dir}:${this.#path}`;
  }

  /** Never throws for a command that fails. Whatever it leaves running is killed. */
  run(command: readonly string[], options: CommandOptions): Promise<Ended> {
    const { cwd, limitMs, stdin = '', hasNetwork = false } = options;
    const env = { HOME: this.home, PATH: this.#path, CI: 'true', LANG: 'C.UTF-8', FORCE_COLOR: '0', npm_config_yes: 'false', ...options.env };
    const user = this.#user;
    const [file, ...args] = user === null ? command : asUser(command, { user, cwd, env, hasNetwork });
    const place = user === null ? { cwd, env } : { cwd: '/', env: { PATH: '/usr/bin:/bin' } };
    return new Promise((resolve) => {
      const child = spawn(file!, args, { ...place, stdio: 'pipe', detached: true });
      const texts = { stdout: '', stderr: '' };
      let timedOut = false;
      for (const name of ['stdout', 'stderr'] as const) {
        child[name].setEncoding('utf8').on('data', (chunk: string) => {
          if (texts[name].length < MAX_OUTPUT) texts[name] += chunk;
        });
      }
      // A command that ends without reading its input is not an error of ours.
      child.stdin.on('error', () => {});
      child.stdin.end(stdin);
      const timer = setTimeout(() => {
        timedOut = true;
        this.#killAll(child.pid);
      }, Math.min(limitMs, this.timeLeftMs));
      const end = (exitCode: number | null) => {
        clearTimeout(timer);
        resolve({ exitCode, timedOut, ...texts });
      };
      child.on('error', (error) => {
        texts.stderr += error.message;
        end(null);
      });
      // What it left running would keep the output open, and get in the way of the next command.
      child.on('exit', () => this.#killAll(child.pid));
      child.on('close', (exitCode) => end(timedOut ? null : exitCode));
    });
  }

  async read(path: string): Promise<string | null> {
    const { exitCode, stdout } = await this.run(['/bin/cat', '--', path], { cwd: this.home, limitMs: 30_000 });
    return exitCode === 0 ? stdout : null;
  }

  async write(path: string, text: string): Promise<void> {
    const { exitCode, stderr } = await this.run(['/usr/bin/tee', '--', path], { cwd: this.home, limitMs: 30_000, stdin: text });
    if (exitCode !== 0) throw new Error(`could not write ${path}: ${stderr}`);
  }

  async isProgram(path: string): Promise<boolean> {
    return (await this.run(['/bin/test', '-x', path], { cwd: this.home, limitMs: 30_000 })).exitCode === 0;
  }

  #killAll(pid: number | undefined): void {
    if (this.#user !== null) {
      // Done before anything else happens, so that it never hits the next command.
      spawnSync('/usr/bin/sudo', ['-n', '/usr/bin/pkill', '-KILL', '-u', this.#user], { stdio: 'ignore' });
      return;
    }
    try {
      if (pid !== undefined) process.kill(-pid, 'SIGKILL');
    } catch {
      // Nothing was left.
    }
  }
}
