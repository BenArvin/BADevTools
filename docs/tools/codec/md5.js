// RFC 1321, for legacy checksums only. Input is a Uint8Array, output is lowercase hex.
const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const constants = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

globalThis.BADevTools ??= {};
globalThis.BADevTools.md5 = function md5(bytes) {
  const block = new DataView(new ArrayBuffer(Math.ceil((bytes.length + 9) / 64) * 64));
  new Uint8Array(block.buffer).set(bytes);
  block.setUint8(bytes.length, 0x80);
  block.setBigUint64(block.byteLength - 8, BigInt(bytes.length) * 8n, true);

  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let offset = 0; offset < block.byteLength; offset += 64) {
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i++) {
      const round = i >>> 4;
      let f, word;
      if (round === 0) { f = (b & c) | (~b & d); word = i; }
      else if (round === 1) { f = (d & b) | (~d & c); word = (5 * i + 1) % 16; }
      else if (round === 2) { f = b ^ c ^ d; word = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); word = (7 * i) % 16; }
      const sum = (a + f + constants[i] + block.getUint32(offset + word * 4, true)) | 0;
      const n = shifts[4 * round + (i % 4)];
      [a, b, c, d] = [d, (b + ((sum << n) | (sum >>> (32 - n)))) | 0, b, c];
    }
    for (const [i, value] of [a, b, c, d].entries()) state[i] = (state[i] + value) | 0;
  }
  const digest = new DataView(new ArrayBuffer(16));
  state.forEach((word, i) => digest.setUint32(i * 4, word, true));
  return Array.from(new Uint8Array(digest.buffer), byte => byte.toString(16).padStart(2, '0')).join('');
};
