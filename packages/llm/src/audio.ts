/**
 * How long a recording is, when the provider does not say. An Ogg Opus file, which is what WhatsApp
 * sends for a voice note, carries its length in the last page: a 48 kHz sample count. For anything
 * else the size stands in at 16 kbit/s, below real speech recordings, so the length is overstated
 * and a workspace's cost is never recorded as less than it was.
 */
export function audioDurationMs(bytes: Uint8Array): number {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isOgg = bytes.length > 27 && data.getUint32(0) === OGG;
  if (isOgg) {
    for (let i = bytes.length - 14; i >= 0; i--) {
      if (bytes[i] !== 0x4f || data.getUint32(i) !== OGG) continue;
      const samples = Number(data.getBigInt64(i + 6, true));
      if (samples > 0) return Math.ceil(samples / 48);
      break;
    }
  }
  return Math.ceil((bytes.length * 8) / 16);
}

/** "OggS" */
const OGG = 0x4f676753;
