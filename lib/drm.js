(function (root) {
  // Sec-MS-GEC v2. Microsoft requires this token on the Edge read-aloud socket.
  // The digest is a custom SHA-256 plus CS64, checked against a captured vector.
  const TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
  const WIN_EPOCH = 11644473600;
  const MASK = 0xffffffffn;

  const SHA256_INITIAL = [
    0x6a09e667n, 0xbb67ae85n, 0x3c6ef372n, 0xa54ff53an,
    0x510e527fn, 0x9b05688cn, 0x1f83d9abn, 0x5be0cd19n,
  ];
  const SHA256_STATE = [
    0xfd9fbea2n, 0x91243ce7n, 0xbe499094n, 0xcd2e1e0an,
    0x6c006f49n, 0x04bd35abn, 0xfeb0a7e4n, 0x03effbd2n,
  ];
  const SHA256_SCHEDULE = [
    0xeb24bf9en, 0x1558691fn, 0xa0c09ee2n, 0x0cfa32ban, 0xa622ee8cn,
    0xd1dd9491n, 0xc0dd25a0n, 0xf9e70ab6n, 0xf0c31573n, 0x7058ce4en,
    0x7188e606n, 0x00e5ab33n, 0xd258b060n, 0x72766564n,
  ];
  const SHA256_K = [
    0x428a2f98n, 0x71374491n, 0xb5c0fbcfn, 0xe9b5dba5n, 0x3956c25bn, 0x59f111f1n,
    0x923f82a4n, 0xab1c5ed5n, 0xd807aa98n, 0x12835b01n, 0x243185ben, 0x550c7dc3n,
    0x72be5d74n, 0x80deb1fen, 0x9bdc06a7n, 0xc19bf174n, 0xe49b69c1n, 0xefbe4786n,
    0x0fc19dc6n, 0x240ca1ccn, 0x2de92c6fn, 0x4a7484aan, 0x5cb0a9dcn, 0x76f988dan,
    0x983e5152n, 0xa831c66dn, 0xb00327c8n, 0xbf597fc7n, 0xc6e00bf3n, 0xd5a79147n,
    0x06ca6351n, 0x14292967n, 0x27b70a85n, 0x2e1b2138n, 0x4d2c6dfcn, 0x53380d13n,
    0x650a7354n, 0x766a0abbn, 0x81c2c92en, 0x92722c85n, 0xa2bfe8a1n, 0xa81a664bn,
    0xc24b8b70n, 0xc76c51a3n, 0xd192e819n, 0xd6990624n, 0xf40e3585n, 0x106aa070n,
    0x19a4c116n, 0x1e376c08n, 0x2748774cn, 0x34b0bcb5n, 0x391c0cb3n, 0x4ed8aa4an,
    0x5b9cca4fn, 0x682e6ff3n, 0x748f82een, 0x78a5636fn, 0x84c87814n, 0x8cc70208n,
    0x90befffan, 0xa4506cebn, 0xbef9a3f7n, 0xc67178f2n,
  ];
  const SHA256_ADJUSTMENT = 0xc9dc06a7n;
  const SHA256_BLOCK_K = SHA256_K.slice();
  SHA256_BLOCK_K[14] = SHA256_ADJUSTMENT;
  const SIGMA0_ADJUSTMENT = 0x059c0b80n;
  const SIGMA1_ADJUSTMENT = 0x000b92c0n;

  const CS64_COEFFICIENTS = [
    [0xe82e91b1n, 0xb32700d0n],
    [0x44de24c6n, 0x88dff51dn],
    [0x3beb65bcn, 0x29514038n],
    [0xc89c5933n, 0xb328cbdfn],
    [0x8d1ec211n, 0xd405b4d5n],
    [0x314ef5d5n, 0x26e55f3cn],
    [0xe92491b1n, 0x607801c6n],
    [0xf0a5b9d5n, 0x82b2c1fbn],
    [0x06064cf3n, 0xfa51a3dan],
    [0xda79fa60n, 0x207cc464n],
    [0xbed20560n, 0x3c3c74f3n],
    [0x89f9c9f8n, 0xd2d14b61n],
    [0x35fa38c6n, 0xbb04a2c1n],
    [0xcb49e3c6n, 0xc5626167n],
  ];
  const CS64_FACTOR = 0x82893933n;
  const CS64_ADJUSTMENT0 = 0xf2f90b1an;
  const CS64_ADJUSTMENT1 = 0x0b1a0000n;

  function u32(value) {
    return BigInt.asUintN(32, BigInt(value));
  }

  function rol16(value) {
    const bits = u32(value);
    return u32((bits << 16n) | (bits >> 16n));
  }

  function sigma0(value) {
    const bits = u32(value);
    return u32((bits >> 7n) ^ (bits << 25n) ^ (bits >> 18n) ^ (bits << 14n) ^ (bits >> 3n));
  }

  function sigma1(value) {
    const bits = u32(value);
    return u32((bits >> 17n) ^ (bits << 15n) ^ (bits >> 19n) ^ (bits << 13n) ^ (bits >> 10n));
  }

  function sha256Rounds(state, words, firstRound, constants) {
    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];
    let f = state[5];
    let g = state[6];
    let h = state[7];
    for (let index = firstRound; index < 64; index += 1) {
      const rotE = e * 0x100000001n;
      const rotA = a * 0x100000001n;
      const t1 = h
        + ((rotE >> 6n) ^ (rotE >> 11n) ^ (rotE >> 25n))
        + (g ^ (e & (f ^ g)))
        + constants[index]
        + words[index];
      const t2 = ((rotA >> 2n) ^ (rotA >> 13n) ^ (rotA >> 22n))
        + ((a & b) | (c & (a | b)));
      const nextA = u32(t1 + t2);
      const nextE = u32(d + t1);
      h = g;
      g = f;
      f = e;
      e = nextE;
      d = c;
      c = b;
      b = a;
      a = nextA;
    }
    return [a, b, c, d, e, f, g, h];
  }

  function expandSchedule(words, firstWord) {
    for (let index = firstWord; index < 64; index += 1) {
      const x = words[index - 2];
      const y = words[index - 15];
      const s1 = (x >> 17n) ^ (x << 15n) ^ (x >> 19n) ^ (x << 13n) ^ (x >> 10n);
      const s0 = (y >> 7n) ^ (y << 25n) ^ (y >> 18n) ^ (y << 14n) ^ (y >> 3n);
      words.push(u32(s1 + words[index - 7] + s0 + words[index - 16]));
    }
  }

  function sha256Init(prefix) {
    const words = new Array(14).fill(0n);
    words.push(BigInt((prefix[0] << 16) | (prefix[1] << 8) | prefix[2]));
    words.push(BigInt(
      ((prefix[3] << 24) | (prefix[4] << 16) | (prefix[5] << 8) | prefix[6]) >>> 0,
    ));
    for (let index = 16; index < 30; index += 1) {
      let value = SHA256_SCHEDULE[index - 16];
      if (index - 2 >= 14) {
        const base = sigma1(words[index - 2]);
        value += index === 16 ? (base ^ SIGMA1_ADJUSTMENT) : base;
      }
      if (index - 7 >= 14) value += words[index - 7];
      if (index - 15 >= 14) {
        const base = sigma0(words[index - 15]);
        value += index === 29 ? (base ^ SIGMA0_ADJUSTMENT) : base;
      }
      words.push(u32(value));
    }
    words.push(u32(
      sigma1(words[28])
      + words[23]
      + sigma0(words[15])
      + words[14]
      + SHA256_ADJUSTMENT
      - SHA256_K[14],
    ));
    expandSchedule(words, 31);
    const working = sha256Rounds(SHA256_STATE, words, 14, SHA256_BLOCK_K);
    return working.map((value, index) => u32(value + SHA256_INITIAL[index]));
  }

  function packU64BE(value) {
    const bytes = new Uint8Array(8);
    let rest = BigInt(value);
    for (let index = 7; index >= 0; index -= 1) {
      bytes[index] = Number(rest & 0xffn);
      rest >>= 8n;
    }
    return bytes;
  }

  function sha256Digest(data) {
    if (data.length < 7) throw new Error("Token salt is too short");
    const length = 57 + data.length;
    const zeroCount = ((55 - length) % 64 + 64) % 64;
    const tail = data.subarray(7);
    const padded = new Uint8Array(tail.length + 1 + zeroCount + 8);
    padded.set(tail, 0);
    padded[tail.length] = 0x80;
    padded.set(packU64BE(length * 8), padded.length - 8);

    let state = sha256Init(data.subarray(0, 7));
    for (let offset = 0; offset < padded.length; offset += 64) {
      const words = [];
      for (let index = 0; index < 16; index += 1) {
        const position = offset + index * 4;
        words.push(BigInt(
          ((padded[position] << 24)
            | (padded[position + 1] << 16)
            | (padded[position + 2] << 8)
            | padded[position + 3]) >>> 0,
        ));
      }
      expandSchedule(words, 16);
      const working = sha256Rounds(state, words, 0, SHA256_K);
      state = working.map((value, index) => u32(value + state[index]));
    }
    const out = new Uint8Array(32);
    state.forEach((value, index) => {
      const bits = Number(value);
      out[index * 4] = (bits >>> 24) & 0xff;
      out[index * 4 + 1] = (bits >>> 16) & 0xff;
      out[index * 4 + 2] = (bits >>> 8) & 0xff;
      out[index * 4 + 3] = bits & 0xff;
    });
    return out;
  }

  function wordsLe4Even(data) {
    const paddedLength = data.length + ((4 - (data.length % 4)) % 4);
    const words = [];
    for (let offset = 0; offset < paddedLength; offset += 4) {
      words.push(BigInt((
        (data[offset] || 0)
        | ((data[offset + 1] || 0) << 8)
        | ((data[offset + 2] || 0) << 16)
        | ((data[offset + 3] || 0) << 24)
      ) >>> 0));
    }
    if (words.length % 2) words.push(0n);
    return words;
  }

  function cs64Digest(data, digest) {
    let keyA = BigInt((digest[0] | (digest[1] << 8) | (digest[2] << 16) | (digest[3] << 24)) >>> 0);
    let keyB = BigInt((digest[4] | (digest[5] << 8) | (digest[6] << 16) | (digest[7] << 24)) >>> 0);
    keyA = u32(keyA | 1n);
    keyB = u32(keyB | 1n);
    const factors = [u32(keyA * CS64_FACTOR), u32(keyB * CS64_FACTOR)];
    const terms = CS64_COEFFICIENTS.map(([coefficient], index) => u32(coefficient * factors[index % 2]));
    const offsets = CS64_COEFFICIENTS.map(([, offset]) => offset);
    const prefixed = new Uint8Array(data.length + 1);
    prefixed.set(data, 1);
    wordsLe4Even(prefixed).forEach((word, index) => {
      let term = word * (index % 2 === 0 ? keyA : keyB);
      let offset = rol16(word) * (index % 2 === 0 ? 0xef0569fbn : 0xc31713dbn);
      if (index === 0) {
        term += CS64_ADJUSTMENT0 * factors[0];
        offset += CS64_ADJUSTMENT1;
      }
      terms.push(u32(term));
      offsets.push(u32(offset));
    });

    let swapAcc = 0n;
    let swapLast = 0n;
    let state = 0n;
    let acc = 0n;
    for (let index = 0; index < terms.length; index += 2) {
      const x = terms[index];
      const y = terms[index + 1];
      let turn = rol16(u32(offsets[index] + x));
      let q = u32(turn * 0x76f50f34n);
      swapAcc += u32(rol16(q) * 0xc3efea97n + q);
      turn = rol16(u32(offsets[index + 1] + y));
      q = u32(turn * 0x1881ce3cn);
      swapLast = u32(rol16(q) * 0x35bd1ec9n + q);
      swapAcc = u32(swapAcc + swapLast);

      state = u32(state * keyA + x);
      state = u32(rol16(state) * 0xcf98b111n);
      state = u32(rol16(state) * 0x87085b9fn);
      state = u32(rol16(state) * 0x12ceb96dn);
      state = u32(rol16(state) * 0x257e1d83n);
      acc += state;
      let mixed = u32(state * keyB + y);
      mixed = u32(rol16(mixed) * 0xa27416f5n);
      mixed = u32(rol16(mixed) * 0xd38396ffn);
      state = u32(rol16(u32(rol16(mixed) * 0x7c932b89n)) * 0xbfa49f69n);
      acc = u32(acc + state);
    }
    return [u32(swapLast ^ state), u32(swapAcc ^ acc)];
  }

  function hexByte(value) {
    return value.toString(16).padStart(2, "0");
  }

  function tokenHash(bytes) {
    const digest = sha256Digest(bytes);
    const [left, right] = cs64Digest(bytes, digest);
    const cs64 = [left, right].map((word) => {
      const bits = Number(word);
      return [bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff]
        .map(hexByte)
        .join("");
    }).join("").toUpperCase();
    const sha = Array.from(digest, hexByte).join("").toUpperCase();
    return `${cs64}-${sha}`;
  }

  function ticksString(unixSeconds) {
    let ticks = Number(unixSeconds) + WIN_EPOCH;
    ticks -= ticks % 300;
    ticks *= 1e9 / 100;
    return Math.round(ticks).toFixed(0);
  }

  function token(unixSeconds) {
    const unix = unixSeconds == null ? Date.now() / 1000 : Number(unixSeconds);
    const material = new TextEncoder().encode(`${ticksString(unix)}${TOKEN}`);
    return tokenHash(material);
  }

  root.TingyiDRM = {
    TOKEN,
    VERSION: "2-143.0.3650.75",
    token,
    ticksString,
  };
})(globalThis);
