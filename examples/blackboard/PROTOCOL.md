---
doc_id: PROTOCOL
updated_by: HUMAN
status: ACTIVE
---

# Async Blackboard Protocol (Minimal Template)

1. **No Direct Agent-to-Agent Chat**: Agents communicate only by writing timestamped drop-ins to `inbox/<TARGET>__<TS>.md`.
2. **Immutable Constitution**: `PROTOCOL.md`, `SOUL*.md`, and `SLOT_*.md` can never be overwritten via `inbox/`.
3. **Deterministic Gate First**: Every drop-in must carry valid YAML frontmatter, zero secrets/PII, and stay within byte/char budgets before promotion to `outputs/` or `state/`.
4. **1-Tap HITL Escalation**: High-impact decisions stay queued until explicitly approved by a human operator.
