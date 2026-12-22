// `flexcli plugin restart` does not reliably reap the backend it replaces, so a
// long dev session accumulates them. Observed after two days of work: five live
// backends for this plugin, two of them started 48 hours earlier and still
// pointing at a stale build, all of them redrawing the same keys every 2s.
// Other plugins had exactly one each.
//
// Runs before `dev` links the plugin. Never touches another plugin's processes,
// and never touches FlexDesigner itself.
import { execFileSync } from 'node:child_process';

const UUID = 'com.fengyu.fish_tank';

function pids() {
  let ps = '';
  try {
    ps = execFileSync('/bin/ps', ['-eo', 'pid=,command='], { encoding: 'utf8' });
  } catch {
    return [];
  }
  return ps
    .split('\n')
    // Match the backend by BOTH the helper binary and our uid, so a stray from
    // another plugin, or an editor with this path open, can never match.
    .filter(l => l.includes('FlexDesigner Helper') && l.includes(`--uid=${UUID}`))
    .map(l => Number(l.trim().split(/\s+/)[0]))
    .filter(p => Number.isInteger(p) && p > 0 && p !== process.pid);
}

const found = pids();
for (const pid of found) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Already gone between listing and killing: fine, that was the goal.
  }
}

console.log(
  found.length
    ? `killed ${found.length} stray backend(s): ${found.join(' ')}`
    : 'no stray backends'
);
