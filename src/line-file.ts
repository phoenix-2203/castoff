import { closeSync, existsSync, fsyncSync, openSync, readFileSync, realpathSync, truncateSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** A file in the folder of a run with one JSON value per line. A kill at any moment loses no line that was written. */
export class LineFile<T> {
  readonly #file: string;

  /** `runDir` is the real path of the run's folder. */
  constructor(runDir: string, name: string) {
    this.#file = join(runDir, name);
    if (existsSync(this.#file) && realpathSync(this.#file) !== this.#file) throw new Error(`${this.#file} must not be a link`);
  }

  /** Null when there is no file. A line that a kill cut in half does not count. */
  read(): T[] | null {
    if (!existsSync(this.#file)) return null;
    const whole = readFileSync(this.#file, 'utf8').split('\n').slice(0, -1);
    return whole.map((line) => JSON.parse(line) as T);
  }

  /** Takes away the half line that a kill can leave, so that every line is whole. */
  repair(): void {
    if (!existsSync(this.#file)) return;
    const bytes = readFileSync(this.#file);
    const end = bytes.lastIndexOf('\n') + 1;
    if (end < bytes.length) truncateSync(this.#file, end);
  }

  /** Writes one line, and returns only when it is on the disk. */
  add(value: T): void {
    const file = openSync(this.#file, 'a');
    try {
      writeSync(file, `${JSON.stringify(value)}\n`);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  }
}
