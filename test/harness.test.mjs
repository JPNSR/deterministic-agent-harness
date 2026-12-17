import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseFrontmatter,
  validateFrontmatter,
  scanSecretsAndPii,
  checkBudget,
  resolveCanonicalDropin,
  compactInbox,
  verifyBlackboardDir
} from '../src/gate.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KIT_ROOT = path.resolve(__dirname, '..');

test('resolveCanonicalDropin protects immutable docs and maps OUT_/STATE_ targets', () => {
  const okOut = resolveCanonicalDropin('OUT_SCOUT__20261217.md');
  assert.equal(okOut.allowed, true);
  assert.equal(okOut.targetFile, 'outputs/OUT_SCOUT.md');

  const blockedSoul = resolveCanonicalDropin('SOUL__20261217.md');
  assert.equal(blockedSoul.allowed, false);
  assert.equal(blockedSoul.reason, 'immutable_document_protected');
});

test('compactInbox promotes valid drop-ins and quarantines secrets / immutable overwrites', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness_compact_'));
  try {
    const inbox = path.join(tmp, 'inbox');
    const root = path.join(tmp, 'board');
    fs.mkdirSync(inbox, { recursive: true });
    fs.mkdirSync(root, { recursive: true });

    fs.writeFileSync(
      path.join(inbox, 'OUT_SCOUT__20261217.md'),
      '---\ndoc_id: OUT_SCOUT\nupdated_by: SCOUT\nstatus: ACTIVE\n---\n# Valid Report\n',
      'utf8'
    );
    const syntheticLeak = ['ghp', '_1234567890', 'abcdefghij123456'].join('');
    fs.writeFileSync(
      path.join(inbox, 'OUT_LEAK__20261217.md'),
      `---\ndoc_id: OUT_LEAK\nupdated_by: SCOUT\nstatus: ACTIVE\n---\n${syntheticLeak}\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(inbox, 'SOUL__20261217.md'),
      '---\ndoc_id: SOUL\nupdated_by: SCOUT\nstatus: ACTIVE\n---\n# Hijack\n',
      'utf8'
    );

    const res = compactInbox({ inboxDir: inbox, rootDir: root, maxBytes: 4096 });
    assert.equal(res.promoted.length, 1);
    assert.equal(res.promoted[0].target, 'outputs/OUT_SCOUT.md');
    assert.ok(fs.existsSync(path.join(root, 'outputs', 'OUT_SCOUT.md')));

    assert.equal(res.rejected.length, 2);
    assert.ok(fs.existsSync(path.join(root, '_rejected', 'OUT_LEAK__20261217.md')));
    assert.ok(fs.existsSync(path.join(root, '_rejected', 'SOUL__20261217.md.reason.txt')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkBudget rejects oversized documents and scanSecretsAndPii detects custom patterns', () => {
  const b = checkBudget('x'.repeat(200), { maxBytes: 100, maxChars: 150 });
  assert.equal(b.ok, false);
  const s = scanSecretsAndPii('contact admin@example.org', [/example\.org/g]);
  assert.equal(s.ok, false);
});

test('CLI verify-dir passes on shipped example blackboard', () => {
  const out = execFileSync(
    process.execPath,
    [path.join(KIT_ROOT, 'bin', 'harness-gate.mjs'), '--verify-dir', path.join(KIT_ROOT, 'examples', 'blackboard'), '--json'],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true);
  assert.ok(parsed.checkedFiles >= 2);
});
