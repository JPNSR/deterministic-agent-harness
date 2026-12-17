# deterministic-agent-harness

A zero-dependency reference implementation of an **Async Blackboard + Dual-Side Deterministic Gate + Write-Only Postbox** architecture for autonomous AI agent teams.

Instead of wiring brittle agent-to-agent chat loops or giving external workers read access to private state, this harness isolates workers behind three mechanical guardrails:

```text
+-------------------+     x-ingest-token      +----------------------+
| External Worker / | ----------------------> | Write-Only Postbox   |
| Scheduled Agent   |   (Zero DB Read Access) | (Edge Function Stub) |
+-------------------+                         +----------+-----------+
                                                         |
                                                         v
+-------------------+     Deterministic Gate  +----------------------+
| Drop-in File      | ----------------------> | _rejected/ (Blocked) |
| inbox/OUT_*.md    |   frontmatter / secret  +----------------------+
+-------------------+   byte budget / target             | PASS
                                                         v
                                              +----------------------+
                                              | Canonical Blackboard |
                                              | outputs/ & state/    |
                                              +----------+-----------+
                                                         |
                                                         v
                                              +----------------------+
                                              | Human 1-Tap HITL     |
                                              | Final Approval Gate  |
                                              +----------------------+
```

## Core Pillars

1. **No Direct Agent-to-Agent Chat (Blackboard Relay)**: Agents read immutable constitution files (`PROTOCOL.md`, `SLOT_*.md`) and exchange state strictly via timestamped drop-ins in `inbox/`. Context pollution and prompt drift are structurally eliminated.
2. **Dual-Side Deterministic Gate (`src/gate.mjs`)**: Never waste LLM tokens checking YAML frontmatter, byte budgets, secret leaks, or protected targets. `compactInbox()` enforces those checks deterministically in Node.js before promoting any drop-in into canonical `outputs/` or `state/`.
3. **Write-Only Postbox Isolation (`supabase/functions/write-only-postbox/index.ts`)**: External workers use constant-time `x-ingest-token` authentication and strict payload size limits, with zero permission to read historical rows.

## Quickstart

```bash
git clone https://github.com/JPNSR/deterministic-agent-harness.git
cd deterministic-agent-harness

# 1. Verify the example blackboard
npm run verify

# 2. Preview inbox compaction (valid drop-in -> outputs/OUT_SCOUT.md)
npm run demo

# 3. Run the deterministic test suite
npm test
```

## CLI Reference (`harness-gate`)

```bash
# Verify every markdown file under a blackboard directory
npx deterministic-agent-harness --verify-dir ./examples/blackboard --max-bytes 24576 --json

# Compact an inbox directory, quarantining secret leaks or immutable target writes
npx deterministic-agent-harness --compact --inbox ./examples/blackboard/inbox --root ./examples/blackboard --dry-run
```

## Programmatic API (`src/gate.mjs`)

- `parseFrontmatter(mdText)` / `validateFrontmatter(meta, requiredKeys)`
- `scanSecretsAndPii(text, extraPatterns)`
- `checkBudget(text, { maxLines, maxChars, maxBytes })`
- `resolveCanonicalDropin(fileNameOrStem, { immutablePattern, allowedPrefixes })`
- `compactInbox({ inboxDir, rootDir, rejectedDir, requiredFrontmatter, maxBytes, maxChars, extraPatterns, dryRun })`
- `verifyBlackboardDir(rootDir, { maxBytes, maxChars, extraPatterns })`

## Security & Scope

- **Zero external npm dependencies**: Uses only Node.js built-ins (`node:fs`, `node:path`).
- **Zero network calls**: All gate verification and compaction run strictly locally.
- **No personal data bundled**: Reference template extracted from production agentic workflows with all private schemas, coordinates, and credentials removed.

## License

MIT — Ryota Sasaki
