---
name: release-readiness-gate
description: Deterministic pre-release security, compliance, and Teamwork Graph context verification gate for Jira software delivery issues.
---

# ContextGuard Release Readiness Gate Skill

Use this skill whenever a developer, tech lead, or release manager asks whether a Jira issue, pull request, or deployment is safe to merge or ship.

## Deterministic Verification Workflow

1. **Gather Cross-App Context First:** Call `fetch-teamwork-context` with the Jira `issueKey` to inspect linked Confluence specs, runbooks, child tasks, blocking incidents, and Teamwork Graph relationships.
2. **Run the 10-Rule Deterministic Gate:** Call `audit-issue-gate` with `issueKey` (and any pasted diff, migration snippet, or release notes in `extraText`). Never guess or fabricate findings; report only findings emitted by the deterministic engine.
3. **Interpret the Score & Decision:**
   - `PASS` (85-100, 0 blockers): Ready to merge/deploy.
   - `WARN` (60-84, 0 blockers): Non-blocking gaps detected; list concrete remediation items.
   - `BLOCK` (<60 or >=1 CRITICAL/HIGH blocker): Must fix blockers before release.
4. **Record an Audit Trail When Requested:** Only call `post-gate-verdict` when the user asks to record the gate decision on the Jira issue or store a compliance snapshot.
5. **Inspect Trends:** Call `list-gate-history` to identify recurring team-wide release bottlenecks (e.g., missing rollback plans, secret patterns, or unlinked runbooks).
