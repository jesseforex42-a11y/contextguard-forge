# Privacy Policy — ContextGuard Release Gate

**Effective Date:** December 7, 2026  
**Publisher:** AlphaRail Studio (`jesseforex42@gmail.com`)

## 1. Runs on Atlassian — Zero External Data Egress
ContextGuard Release Gate is built natively on Atlassian Forge (`nodejs24.x`) and is eligible for the **Runs on Atlassian** program. It declares **zero external egress URLs** and **zero external LLM API calls**. All issue analysis, Teamwork Graph checks, and audit snapshot persistence execute exclusively inside Atlassian's hosted Forge runtime and Forge Key-Value Store (`@forge/kvs`).

## 2. Data Accessed
ContextGuard accesses only the minimum Jira and Confluence fields required to evaluate release readiness when explicitly invoked by a user, Rovo Agent, or MCP client:
- Jira issue summary, description, labels, status, issue links, remote links, and recent comments;
- Linked Confluence page titles/URLs via Atlassian Teamwork Graph (`read:graph:*`).

## 3. Data Storage & Retention
ContextGuard stores only compact, non-PII gate audit snapshots (`issueKey`, `evaluatedAt`, `score`, `verdict`, `ruleIds`) inside your site's isolated Atlassian Forge KVS storage. Potential secrets matched by `SEC-01` are automatically redacted before display or comment posting and are never stored in plaintext.

## 4. No Personal Data Sale or Third-Party Sharing
ContextGuard does not collect, sell, rent, or transmit personal data to any third-party servers. Uninstalling the app deletes its Forge storage in accordance with Atlassian's standard Forge lifecycle.

## 5. Contact
For privacy or support inquiries, contact `jesseforex42@gmail.com`.
