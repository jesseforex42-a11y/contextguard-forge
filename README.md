# ContextGuard — Zero-Token Security & Release Readiness Context Gate

Built for **Codegeist 2026** (`Apps for Software Teams` + all 4 Bonus Tracks: **Rovo Agent/Skill/Action**, **Forge MCP Server (`rovo:mcp`)**, **Teamwork Graph**, and **Atlassian Marketplace**).

## Why ContextGuard?

Engineering teams ship faster with AI coding agents, yet production regressions still slip through Jira because security checks, rollback plans, test evidence, and Confluence specs live in separate silos — and naive LLM wrappers hallucinate or burn API budgets on every ticket.

**ContextGuard** runs a **100% deterministic, zero-external-LLM-cost** 10-rule release readiness and security gate natively inside Atlassian Forge (`nodejs24.x`):

1. **Jira Issue Panel (`jira:issuePanel`, UI Kit):** Instant `PASS` / `WARN` / `BLOCK` score (`0–100`), Teamwork Graph coverage counters, optional PR diff/SQL migration scanner, and one-click structured Jira ADF verdict comments persisted in Forge KVS.
2. **Rovo Agent + Skill + Actions (`rovo:agent`, `rovo:skill`, `action`):** `ContextGuard Gatekeeper` follows a bundled `skills/release-readiness-gate/SKILL.md` playbook calling 4 grounded Forge actions (`audit-issue-gate`, `fetch-teamwork-context`, `post-gate-verdict`, `list-gate-history`).
3. **Atlassian Forge MCP Server (`rovo:mcp`):** Exposes the exact same 4 deterministic tools to Rovo Studio and external MCP clients (Cursor, Claude Desktop, VS Code, Antigravity) so developers run pre-merge Jira+TWG gates directly from their IDE.
4. **Teamwork Graph Integration (`asApp().requestGraph` + Jira links fallback):** Traverses `graphStore.issueHasLinkedConfluencePage` and Jira issue/remote links to detect missing design specs/runbooks and unresolved blocking incidents before release.

## Deterministic Rule Set (10 Checks, <1ms Runtime, $0 LLM Cost)

- `SEC-01` (CRITICAL, -35): Hardcoded secrets / tokens / PEM keys (with automatic evidence redaction)
- `SEC-02` (CRITICAL, -35): Auth/RLS bypass flags, permissive wildcard CORS+credentials, `0.0.0.0/0` admin exposure, unpinned `SECURITY DEFINER`
- `SEC-03` (HIGH, -22): Destructive SQL (`DROP TABLE`, `TRUNCATE`, unscoped `DELETE FROM`, force push)
- `SEC-04` (HIGH, -20): Unsafe execution / injection sinks (`eval`, raw shell interpolation, `dangerouslySetInnerHTML`, interpolated SQL)
- `SEC-05` (HIGH, -18): Financial float/truncation hazards & swallowed empty `catch {}` blocks
- `REL-01` (HIGH, -18): Open blocking issues or active incidents detected via Jira/Teamwork Graph
- `REL-02` (MEDIUM, -12): Missing rollback / revert / feature-flag plan on production-impacting changes
- `REL-03` (MEDIUM, -12): Missing automated test or staging verification evidence
- `TWG-01` (MEDIUM, -10): Orphaned release context (missing linked Confluence runbook/spec/PR in Teamwork Graph)
- `TWG-02` (LOW, -6): Missing Acceptance Criteria or unresolved `TODO`/`TBD`/`FIXME` markers

## Local Verification

```bash
npm install
npm test
npm run typecheck
npm run lint:forge
```
