# Codegeist 2026 — Devpost Submission Pack: ContextGuard Release Gate

## Basic Info
- **Project Name:** ContextGuard Release Gate
- **Tagline (<=60 chars):** Zero-token security & Teamwork Graph release gate for Jira
- **Main Category:** Apps for Software Teams
- **Bonus Prizes Targeted (ALL 4):**
  1. Best Rovo Agent / Skill / Action (`rovo:agent` + `rovo:skill` + 4 `action` modules)
  2. Best Atlassian Forge MCP Server (`rovo:mcp` exposing all 4 deterministic tools)
  3. Best Teamwork Graph Integration (`asApp().requestGraph` + `read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`)
  4. Atlassian Marketplace Submission (Runs on Atlassian eligible, zero egress)
- **Live Forge App ID:** `f7c07d42-68fa-4ac9-aca1-9003976b0db5` (`v2.0.0`, `production`, Runs on Atlassian eligible)
- **Live Demo Site:** `https://one-atlas-slbz.atlassian.net` (`MOBL-59` BLOCK demo, `MOBL-60` PASS 100/100 demo, Confluence Runbook `2719745`)

## Inspiration
AI coding assistants have doubled PR velocity, yet production outages, leaked secrets, destructive SQL migrations, and undocumented hotfixes still slip through Jira because security checks, test evidence, rollback plans, and Confluence runbooks live across fragmented tabs. Existing "AI reviewer" plugins send sensitive proprietary code to third-party LLM endpoints, hallucinate findings, and incur unpredictable token costs.

We built **ContextGuard Release Gate** to solve this with a **100% deterministic, zero-egress, zero-LLM-cost** security and Teamwork Graph release gate running natively on **Atlassian Forge (`nodejs24.x`)**.

## What It Does
ContextGuard evaluates any Jira software delivery ticket — plus optional pasted PR diffs, SQL migrations, or deployment notes — in **under 1 millisecond** against **10 battle-tested security, release-readiness, and Teamwork Graph rules**:

1. **`SEC-01` (CRITICAL, -35):** Detects hardcoded secrets/tokens/PEM keys and automatically redacts matched tokens before rendering or commenting.
2. **`SEC-02` (CRITICAL, -35):** Flags authorization/RLS bypasses (`skipAuth: true`, wildcard CORS + credentials, `0.0.0.0/0` admin exposure, unpinned `SECURITY DEFINER`).
3. **`SEC-03` (HIGH, -22):** Blocks destructive schema/data mutations (`DROP TABLE`, `TRUNCATE`, unscoped `DELETE FROM`, force pushes).
4. **`SEC-04` (HIGH, -20):** Catches unsafe execution & injection sinks (`eval`, raw shell interpolation, `dangerouslySetInnerHTML`, interpolated SQL).
5. **`SEC-05` (HIGH, -18):** Flags financial floating-point/truncation hazards and silently swallowed `catch {}` blocks.
6. **`REL-01` (HIGH, -18):** Detects unresolved blocking issues or active P0/P1 incidents linked in Jira / Teamwork Graph.
7. **`REL-02` (MEDIUM, -12):** Requires a rollback, revert, canary, or feature-flag mitigation plan on production-impacting changes.
8. **`REL-03` (MEDIUM, -12):** Verifies concrete automated test or staging QA verification evidence.
9. **`TWG-01` (MEDIUM, -10):** Traverses **Atlassian Teamwork Graph** (`graphStore.issueHasLinkedConfluencePage` + Jira links) to confirm a linked Confluence design spec, ADR, or runbook exists.
10. **`TWG-02` (LOW, -6):** Flags missing Acceptance Criteria or unresolved `TODO`/`TBD`/`FIXME` placeholders.

Every surface shares the exact same deterministic engine:
- **Jira Issue Panel (`jira:issuePanel`, UI Kit):** Shows live `PASS / WARN / BLOCK` badge, `0–100` score, Teamwork Graph coverage counts, diff/migration scanner textarea, and one-click structured Jira ADF verdict comments backed by `@forge/kvs` audit history.
- **Rovo Agent + Bundled Rovo Skill (`rovo:agent` + `rovo:skill` + 4 `action`s):** `ContextGuard Gatekeeper` follows `skills/release-readiness-gate/SKILL.md` so every Rovo verdict is strictly grounded in tool outputs — zero hallucinated rules.
- **Atlassian Forge MCP Server (`rovo:mcp`):** Exposes `audit-issue-gate`, `fetch-teamwork-context`, `post-gate-verdict`, and `list-gate-history` directly to Rovo Studio and external MCP-compatible IDEs (VS Code, Cursor, Claude Desktop) so developers run pre-merge Jira gates without leaving their editor.

## How We Built It
- **Runtime:** Atlassian Forge `nodejs24.x` (`@forge/cli 16.1.0`), strict TypeScript, React UI Kit (`@forge/react`), `@forge/api`, `@forge/kvs`, `@forge/resolver`.
- **Zero External Egress (`Runs on Atlassian` Eligible):** 100% hosted on Atlassian infrastructure with zero third-party HTTP calls or paid external LLM dependencies.
- **Teamwork Graph Scopes:** Uses official per-object-type Teamwork Graph scopes (`read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`) installed across both Jira and Confluence, with automatic fallback to Jira REST issue/remote links when a new site has sparse graph edges.
- **Fault-Injected Verification:** Verified locally with `7/7` fault-injected Node 24 TypeScript unit tests (`6.39ms`, proving every rule catches injected faults and clean tickets score `100/100`), `tsc --noEmit` (`0` errors), and live production deployment on `one-atlas-slbz.atlassian.net`.

## Challenges We Ran Into
- **Teamwork Graph Scope Evolution:** Migrated from retired EAP product-wide scopes (`read:graph:jira`) to official per-object-type scopes (`read:graph:issue:jira`, `read:graph:page:confluence`, etc.) and installed ContextGuard across both Jira and Confluence.
- **Forge Manifest & Bundler Precision:** Resolved Forge `ts-loader` emission constraints and 23-character function key limits to achieve a clean zero-error `forge deploy -e production` passing the **Runs on Atlassian** bar.
- **Handling Jira Cloud ADF Safely:** Built a recursive ADF text extractor and structured ADF verdict comment formatter so rich Jira descriptions, inline Confluence smart links, and code blocks are scanned accurately.

## Accomplishments That We're Proud Of
- Unifying **Jira UI Kit + Rovo Agent + Rovo Skill + Forge MCP Server + Teamwork Graph + Forge KVS** in a single zero-egress, **Runs on Atlassian**-eligible production app (`v2.0.0`) with `<1ms` evaluation latency and `$0` recurring LLM cost.

## What's Next for ContextGuard
- Custom per-project rule packs stored in Forge KVS / SQL, Bitbucket PR diff auto-ingestion via Teamwork Graph Connector, and Atlassian Marketplace listing.
