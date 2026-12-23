import { inflateRawSync } from 'node:zlib';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const END_SIZE = 22;

/**
 * The text of the one file in a zip archive, which has to have this name. Nothing is written to the disk, and never more
 * than `maxBytes` are unpacked, whatever the archive says about itself.
 */
export function readOnlyFile(zip: Buffer, name: string, maxBytes: number): string {
  const bad = (what: string) => new Error(`the archive is not what it should be (${what})`);
  try {
    // The list of files is at the end. A comment could come after it, but ours has none.
    const end = zip.length - END_SIZE;
    if (end < 0 || zip.readUInt32LE(end) !== END) throw bad('no list of files');
    if (zip.readUInt16LE(end + 10) !== 1) throw bad('not exactly one file');
    const entry = zip.readUInt32LE(end + 16);
    if (zip.readUInt32LE(entry) !== ENTRY) throw bad('no such file');
    const nameSize = zip.readUInt16LE(entry + 28);
    if (zip.toString('utf8', entry + 46, entry + 46 + nameSize) !== name) throw bad('another file');
    const method = zip.readUInt16LE(entry + 10);
    const size = zip.readUInt32LE(entry + 20);
    const local = zip.readUInt32LE(entry + 42);
    if (zip.readUInt32LE(local) !== LOCAL) throw bad('no such file');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(start, start + size);
    if (packed.length !== size || size > maxBytes) throw bad('its size');
    if (method === 0) return packed.toString('utf8');
    if (method !== 8) throw bad('its way of packing');
    return inflateRawSync(packed, { maxOutputLength: maxBytes }).toString('utf8');
  } catch (error) {
    const { code } = error as { code?: unknown };
    if (code === 'ERR_BUFFER_TOO_LARGE') throw bad('too large when unpacked');
    if (typeof code === 'string') throw bad('it cannot be unpacked');
    throw error;
  }
}
