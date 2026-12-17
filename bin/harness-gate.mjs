#!/usr/bin/env node
/**
 * bin/harness-gate.mjs
 * Zero-dependency CLI for Deterministic Blackboard Verification & Inbox Compaction.
 */

import path from 'node:path';
import { verifyBlackboardDir, compactInbox } from '../src/gate.mjs';

function parseArgs(argv) {
  const opts = {
    mode: 'verify',
    verifyDir: '.',
    inboxDir: '',
    rootDir: '.',
    rejectedDir: '',
    maxBytes: 24576,
    maxChars: 12000,
    dryRun: false,
    json: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--compact') opts.mode = 'compact';
    else if (a === '--verify-dir' && argv[i + 1]) { opts.mode = 'verify'; opts.verifyDir = argv[++i]; }
    else if (a === '--inbox' && argv[i + 1]) opts.inboxDir = argv[++i];
    else if (a === '--root' && argv[i + 1]) opts.rootDir = argv[++i];
    else if (a === '--rejected' && argv[i + 1]) opts.rejectedDir = argv[++i];
    else if (a === '--max-bytes' && argv[i + 1]) opts.maxBytes = Number(argv[++i]);
    else if (a === '--max-chars' && argv[i + 1]) opts.maxChars = Number(argv[++i]);
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--json') opts.json = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.help) {
  console.log(`Usage:
  harness-gate --verify-dir <blackboard-dir> [--max-bytes 24576] [--json]
  harness-gate --compact --inbox <inbox-dir> --root <blackboard-dir> [--dry-run] [--json]`);
  process.exit(0);
}

if (opts.mode === 'compact') {
  if (!opts.inboxDir) {
    console.error('Error: --inbox <dir> is required with --compact');
    process.exit(2);
  }
  const res = compactInbox({
    inboxDir: path.resolve(opts.inboxDir),
    rootDir: path.resolve(opts.rootDir),
    rejectedDir: opts.rejectedDir ? path.resolve(opts.rejectedDir) : '',
    maxBytes: opts.maxBytes,
    maxChars: opts.maxChars,
    dryRun: opts.dryRun
  });
  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(`[compact] promoted=${res.promoted.length} rejected=${res.rejected.length} dryRun=${opts.dryRun}`);
    for (const r of res.rejected) {
      console.error(`  REJECTED ${r.file}: ${r.reasons.join(', ')}`);
    }
  }
  process.exit(res.rejected.length > 0 ? 1 : 0);
}

const vres = verifyBlackboardDir(path.resolve(opts.verifyDir), {
  maxBytes: opts.maxBytes,
  maxChars: opts.maxChars
});
if (opts.json) {
  console.log(JSON.stringify(vres, null, 2));
} else {
  console.log(`[verify] checkedFiles=${vres.checkedFiles} ok=${vres.ok}`);
  for (const err of vres.errors) console.error(`  ERROR: ${err}`);
}
process.exit(vres.ok ? 0 : 1);
