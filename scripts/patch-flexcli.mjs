// @eniac/flexcli 1.0.7 imports JSON with the old `assert { type: 'json' }`
// syntax, which Node removed in v22 (it became `with { type: 'json' }`).
// src/index.js imports that module at the top level, so on a modern Node
// EVERY flexcli command dies with `SyntaxError: Unexpected identifier 'assert'`
// before it runs -- link, unlink, debug, restart, pack, the lot.
//
// One-line fix, applied on postinstall so it survives `npm install`.
// ponytail: sed over patch-package; a whole dependency to rewrite one token
// is not worth it. Delete this file when flexcli ships the fix upstream.
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'node_modules/@eniac/flexcli/src/commands/pack.js';

try {
  const before = readFileSync(FILE, 'utf8');
  const after = before.replace(/\bassert(\s*\{\s*type:\s*'json'\s*\})/g, 'with$1');
  if (after !== before) {
    writeFileSync(FILE, after);
    console.log('patched flexcli: import assert -> import with');
  }
} catch (error) {
  // Not fatal: flexcli is dev-only, and a future version may not need this.
  if (error.code !== 'ENOENT') throw error;
}
