/**
 * src/gate.mjs
 * Pure zero-dependency deterministic harness for markdown blackboards & drop-in inboxes.
 */

import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_SECRET_PATTERNS = [
  /sb_secret_[A-Za-z0-9._-]{8,}/g,
  /eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /ghp_[0-9A-Za-z]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g
];

export const DEFAULT_IMMUTABLE_PATTERN = /^(?:SOUL(?:_.*)?|PROTOCOL|USER|AGENTS|SLOT_.*|SCHEMA_.*)$/i;
export const DEFAULT_ALLOWED_PREFIXES = ['OUT_', 'EV_', 'STATE_', 'MEM_'];

/**
 * Parses leading YAML frontmatter delimited by --- lines.
 */
export function parseFrontmatter(mdText) {
  const text = String(mdText || '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) return { hasFrontmatter: false, meta: {}, body: text };
  const meta = {};
  for (const rawLine of m[1].split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    meta[k] = v;
  }
  return {
    hasFrontmatter: true,
    meta,
    body: text.slice(m[0].length)
  };
}

/**
 * Verifies required frontmatter keys are present and non-empty.
 */
export function validateFrontmatter(meta, requiredKeys = ['doc_id', 'updated_by', 'status']) {
  const missing = [];
  for (const key of requiredKeys) {
    if (!meta || !String(meta[key] || '').trim()) {
      missing.push(key);
    }
  }
  return {
    ok: missing.length === 0,
    missing
  };
}

/**
 * Scans text for embedded secrets or caller-supplied PII regexes without logging values.
 */
export function scanSecretsAndPii(text, extraPatterns = []) {
  const content = String(text || '');
  const hits = [];
  for (const re of [...DEFAULT_SECRET_PATTERNS, ...extraPatterns]) {
    re.lastIndex = 0;
    if (re.test(content)) {
      hits.push(re.source);
    }
  }
  return {
    ok: hits.length === 0,
    matchedPatterns: hits
  };
}

/**
 * Checks line, char, and UTF-8 byte budgets.
 */
export function checkBudget(text, { maxLines = Infinity, maxChars = 12000, maxBytes = 24576 } = {}) {
  const content = String(text || '');
  const lines = content.length === 0 ? 0 : content.split(/\r?\n/).length;
  const chars = content.length;
  const bytes = Buffer.byteLength(content, 'utf8');
  const violations = [];
  if (lines > maxLines) violations.push(`lines ${lines} > maxLines ${maxLines}`);
  if (chars > maxChars) violations.push(`chars ${chars} > maxChars ${maxChars}`);
  if (bytes > maxBytes) violations.push(`bytes ${bytes} > maxBytes ${maxBytes}`);
  return {
    ok: violations.length === 0,
    lines,
    chars,
    bytes,
    violations
  };
}

/**
 * Strips timestamp drop-in suffix (e.g. OUT_SCOUT__20261217 -> OUT_SCOUT) and checks write eligibility.
 */
export function resolveCanonicalDropin(
  fileNameOrStem,
  {
    immutablePattern = DEFAULT_IMMUTABLE_PATTERN,
    allowedPrefixes = DEFAULT_ALLOWED_PREFIXES
  } = {}
) {
  const baseNoExt = path.basename(String(fileNameOrStem || ''), '.md');
  const stem = baseNoExt
    .replace(/__\d{8}(?:_\d{4,6})?$/, '')
    .replace(/\s*\(\d+\)$/, '')
    .trim();

  if (!stem) {
    return { allowed: false, stem: '', targetFile: '', reason: 'empty_stem' };
  }
  if (immutablePattern.test(stem)) {
    return { allowed: false, stem, targetFile: '', reason: 'immutable_document_protected' };
  }
  const hasAllowedPrefix = allowedPrefixes.some((p) => stem.startsWith(p));
  if (!hasAllowedPrefix) {
    return { allowed: false, stem, targetFile: '', reason: 'unrecognized_target_prefix' };
  }
  const subDir = stem.startsWith('OUT_') || stem.startsWith('EV_') ? 'outputs' : 'state';
  const targetRel = path.posix.join(subDir, `${stem}.md`);
  return { allowed: true, stem, targetFile: targetRel, reason: 'ok' };
}

/**
 * Verifies every markdown file under a blackboard directory (excluding inbox/ and _rejected/).
 */
export function verifyBlackboardDir(rootDir, opts = {}) {
  const absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot)) {
    return { ok: false, checkedFiles: 0, errors: [`Directory not found: ${absRoot}`] };
  }
  const maxBytes = Number.isFinite(opts.maxBytes) ? opts.maxBytes : 24576;
  const maxChars = Number.isFinite(opts.maxChars) ? opts.maxChars : 12000;
  const extraPatterns = Array.isArray(opts.extraPatterns) ? opts.extraPatterns : [];
  const errors = [];
  let checkedFiles = 0;

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'inbox' || entry.name === '_rejected' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        checkedFiles += 1;
        const rel = path.relative(absRoot, full).replace(/\\/g, '/');
        const text = fs.readFileSync(full, 'utf8');
        const sec = scanSecretsAndPii(text, extraPatterns);
        if (!sec.ok) {
          errors.push(`${rel}: secret/PII pattern matched (${sec.matchedPatterns.join(', ')})`);
        }
        const budget = checkBudget(text, { maxBytes, maxChars });
        if (!budget.ok) {
          errors.push(`${rel}: budget exceeded (${budget.violations.join('; ')})`);
        }
      }
    }
  }

  walk(absRoot);
  return { ok: errors.length === 0, checkedFiles, errors };
}

/**
 * Deterministic inbox compactor:
 *  - Reads drop-in *.md files from inboxDir
 *  - Rejects immutable targets, missing frontmatter, secret leaks, or budget overruns into _rejected/
 *  - Promotes valid files to their canonical outputs/ or state/ targets inside rootDir
 */
export function compactInbox({
  inboxDir,
  rootDir,
  rejectedDir = '',
  requiredFrontmatter = ['doc_id', 'updated_by', 'status'],
  maxBytes = 24576,
  maxChars = 12000,
  extraPatterns = [],
  dryRun = false
}) {
  const absInbox = path.resolve(inboxDir);
  const absRoot = path.resolve(rootDir);
  const absRejected = path.resolve(rejectedDir || path.join(absRoot, '_rejected'));

  const result = {
    ok: true,
    promoted: [],
    rejected: [],
    skipped: 0
  };

  if (!fs.existsSync(absInbox)) {
    return result;
  }

  const files = fs.readdirSync(absInbox).filter((f) => f.endsWith('.md')).sort();
  for (const file of files) {
    const srcPath = path.join(absInbox, file);
    const text = fs.readFileSync(srcPath, 'utf8');
    const reasons = [];

    const route = resolveCanonicalDropin(file);
    if (!route.allowed) {
      reasons.push(`route_blocked:${route.reason}`);
    }

    const fm = parseFrontmatter(text);
    if (!fm.hasFrontmatter) {
      reasons.push('missing_frontmatter');
    } else {
      const fmCheck = validateFrontmatter(fm.meta, requiredFrontmatter);
      if (!fmCheck.ok) {
        reasons.push(`missing_frontmatter_keys:${fmCheck.missing.join(',')}`);
      }
    }

    const sec = scanSecretsAndPii(text, extraPatterns);
    if (!sec.ok) {
      reasons.push(`secret_or_pii_detected:${sec.matchedPatterns.length}`);
    }

    const budget = checkBudget(text, { maxBytes, maxChars });
    if (!budget.ok) {
      reasons.push(`budget_exceeded:${budget.violations.join('|')}`);
    }

    if (reasons.length > 0) {
      result.rejected.push({ file, reasons });
      if (!dryRun) {
        fs.mkdirSync(absRejected, { recursive: true });
        const dest = path.join(absRejected, file);
        fs.renameSync(srcPath, dest);
        fs.writeFileSync(`${dest}.reason.txt`, reasons.join('\n') + '\n', 'utf8');
      }
      continue;
    }

    const destPath = path.join(absRoot, route.targetFile);
    result.promoted.push({ file, target: route.targetFile, bytes: budget.bytes });
    if (!dryRun) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, text, 'utf8');
      fs.unlinkSync(srcPath);
    }
  }

  return result;
}
