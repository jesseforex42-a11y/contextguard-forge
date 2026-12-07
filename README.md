# ContextGuard Release Gate v3.0 — Zero-Egress Security, Workflow Blocker & Portfolio Release Gate

Built for **Codegeist 2026** (`Apps for Software Teams` + Bonus Tracks: **Best Agents — Rovo/Assignable agents**, **Best app with Atlassian MCP**, **Best apps with Teamwork Graph integration**, and **Runs on Atlassian** — zero external egress!).

## Why ContextGuard v3.0?

Engineering teams ship faster than ever, yet production regressions still slip through Jira because security checks, rollback plans, test evidence, and Confluence specs live in separate silos — and naive LLM wrappers hallucinate, leak code off-platform, or burn API budgets on every ticket.

**ContextGuard v3.0** runs a **100% deterministic, zero-external-egress (`Runs on Atlassian`)** 10-rule release readiness and security gate natively inside Atlassian Forge (`nodejs24.x`) across **6 Atlassian extension points**:

1. **Jira Project Command Center (`jira:projectPage`, UI Kit):** Portfolio-wide release readiness dashboard on the Jira project sidebar showing average sprint readiness score, `PASS / WARN / BLOCK` counts, top recurring blockers across the project, and a **1-click `Scan Project Issues (Live Jira + TWG)`** live JQL + Teamwork Graph sweep persisted in Forge KVS.
2. **Jira Workflow Transition Blocker (`jira:workflowValidator`):** Real fail-closed Jira workflow validator (`ContextGuard Release Gate Blocker`) that physically blocks issue transitions (e.g., `In Progress -> Done`) whenever `verdict === "BLOCK"`, displaying exact violated rule IDs (`SEC-01`, `SEC-02`, `REL-01`).
3. **Jira Issue Panel (`jira:issuePanel`, UI Kit):** Instant `PASS / WARN / BLOCK` score (`0–100`), Teamwork Graph coverage counters, optional PR diff/SQL migration scanner, and **1-click `Sync Gate Label & Post Verdict`** (applies `contextguard-blocked` / `contextguard-warn` / `contextguard-verified` governance labels + posts redacted ADF audit comment).
4. **Rovo Agent + Bundled Skill (`rovo:agent`, `rovo:skill`):** `ContextGuard Gatekeeper` executes `skills/release-readiness-gate/SKILL.md` across **5 grounded Forge actions** (`audit-issue-gate`, `fetch-teamwork-context`, `post-gate-verdict`, `list-gate-history`, `apply-gate-remediation`).
5. **Atlassian Forge MCP Server (`rovo:mcp`):** Exposes the exact same **5 deterministic tools** to Rovo Studio and external MCP clients (Cursor, Claude Desktop, VS Code, Antigravity) so developers run pre-merge Jira + Teamwork Graph gates directly from their IDE.
6. **Teamwork Graph Integration (`asApp().requestGraph` + 4 official scopes):** Traverses `graphStore.issueHasLinkedConfluencePage` (`read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`) and Jira issue/remote links to detect missing design specs/runbooks and unresolved blocking incidents.

## Deterministic Rule Set (10 Checks, <1ms Runtime, $0 External LLM Cost)

- `SEC-01` (CRITICAL, -35): Hardcoded secrets / tokens / PEM keys (automatic evidence redaction e.g. `AKIA***LE`)
- `SEC-02` (CRITICAL, -35): Auth/RLS bypass flags, wildcard CORS+credentials, `0.0.0.0/0` admin exposure, unpinned `SECURITY DEFINER`
- `SEC-03` (HIGH, -22): Destructive SQL (`DROP TABLE`, `TRUNCATE`, unscoped `DELETE FROM`, force push)
- `SEC-04` (HIGH, -20): Unsafe execution / injection sinks (`eval`, raw shell interpolation, `dangerouslySetInnerHTML`, interpolated SQL)
- `SEC-05` (HIGH, -18): Financial float/truncation hazards & swallowed empty `catch {}` blocks
- `REL-01` (HIGH, -18): Open blocking issues or active incidents detected via Jira/Teamwork Graph
- `REL-02` (MEDIUM, -12): Missing rollback / revert / feature-flag plan on production-impacting changes
- `REL-03` (MEDIUM, -12): Missing automated test or staging verification evidence
- `TWG-01` (MEDIUM, -10): Orphaned release context (missing linked Confluence runbook/spec/PR in Teamwork Graph)
- `TWG-02` (LOW, -6): Missing Acceptance Criteria or unresolved `TODO`/`TBD`/`FIXME` markers

## Local Verification (9/9 Automated Tests)

```bash
npm install
npm test
npm run typecheck
npm run lint:forge
```

## License

MIT — AlphaRail Studio (`jesseforex42@gmail.com`)
