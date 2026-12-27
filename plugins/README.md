# Optional Office & IM Plugins

**English** | [中文主页](../README.zh-CN.md)

The core `agent-memory` workflow (`recall`, `assess`, `capture`, `dream`, `review`, `stats`, `doctor`) works **100% locally** with zero chat or office integrations.

If you want daily reflection reports or review reminders delivered to your team's collaboration tool, you can enable one or more optional plugins below.

---

## Supported Plugins (Verified Against Official Platform Specs)

Inspect available plugins and their current status anytime:

```bash
agent-memory plugins
```

| `type` | Platform | Region | Extra CLI | Official Endpoint, Signing & Payload Spec |
| --- | --- | --- | --- | --- |
| `feishu` | Feishu / Lark (飞书) | CN / Global | None (Webhook) / Optional `lark-cli` | `open.feishu.cn` or `open.larksuite.com` `/open-apis/bot/v2/hook/<token>`; Interactive Card JSON; optional HMAC-SHA256 `secretEnv` (key = `${ts}\n${secret}`, Unix seconds); checks `code === 0` / `StatusCode === 0`. Full Bitable + Docx + Bot DM mode also available via [Feishu SOP](../references/feishu.md). |
| `wecom` | WeCom (企业微信) | China | None | `qyapi.weixin.qq.com/cgi-bin/webhook/send?key=<key>`; Markdown with UTF-8 **4096-byte** safe truncation; checks `errcode === 0`; rate limit 20 msg/min. No separate signing secret. |
| `dingtalk` | DingTalk (钉钉) | China | None | `oapi.dingtalk.com/robot/send?access_token=<token>`; Markdown; optional HMAC-SHA256 `secretEnv` (`SEC...`, ms timestamp, query `timestamp` + `sign`); checks `errcode === 0`; rate limit 20 msg/min. |
| `slack` | Slack | Global | None | `hooks.slack.com/services/T.../B.../<token>` (or `hooks.gov.slack.com`); Block Kit (`header` <= 150 chars, `section` <= 3000 chars, `actions` link buttons, `context`) + fallback `text`; checks HTTP 200 plain text `"ok"`. |
| `teams` | Microsoft Teams | Global | None | **Power Automate Workflows** (`*.api.powerplatform.com` / `*.logic.azure.com`, replacing Office 365 Connectors retired May 2026); Adaptive Card v1.4 with `contentUrl: null` & `msteams.width: "Full"`; accepts HTTP 202 / 200. |
| `discord` | Discord | Global | None | `discord.com` / `discordapp.com` / `canary` / `ptb` `/api/webhooks/<id>/<token>` (supports `?thread_id=...`); Rich Embeds (`title` <= 256, `description` <= 4096, `footer`); accepts HTTP 204 No Content / 200. |
| `webhook` | Generic HTTPS Webhook (n8n / Zapier / Make / Mattermost / Custom) | Global | None | Public HTTPS only (SSRF blocks localhost, RFC1918, IPv6 ULA/link-local); optional `secretEnv` adds `X-Agent-Memory-Signature-256: sha256=<hex>` & `X-Agent-Memory-Timestamp`. |

---

## Configuration (Zero Secrets in `config.json`)

**Never put raw webhook URLs or signing secrets into `config.json`.**
Configure only the **environment variable names** (`webhookEnv`, optional `secretEnv` for `feishu`, `dingtalk`, and `webhook`) via `setup --configure` or the local Web Workbench (`agent-memory ui` → **Git & Plugins**):

```bash
agent-memory setup --configure <<'JSON'
{
  "connectors": [
    {
      "type": "feishu",
      "name": "team-feishu",
      "webhookEnv": "AGENT_MEMORY_FEISHU_WEBHOOK",
      "secretEnv": "AGENT_MEMORY_FEISHU_SECRET"
    },
    {
      "type": "wecom",
      "name": "cn-wecom",
      "webhookEnv": "AGENT_MEMORY_WECOM_WEBHOOK"
    },
    {
      "type": "dingtalk",
      "name": "cn-dingtalk",
      "webhookEnv": "AGENT_MEMORY_DINGTALK_WEBHOOK",
      "secretEnv": "AGENT_MEMORY_DINGTALK_SECRET"
    },
    {
      "type": "slack",
      "name": "eng-slack",
      "webhookEnv": "AGENT_MEMORY_SLACK_WEBHOOK"
    },
    {
      "type": "teams",
      "name": "eng-teams",
      "webhookEnv": "AGENT_MEMORY_TEAMS_WEBHOOK"
    },
    {
      "type": "discord",
      "name": "oss-discord",
      "webhookEnv": "AGENT_MEMORY_DISCORD_WEBHOOK"
    },
    {
      "type": "webhook",
      "name": "n8n-workflow",
      "webhookEnv": "AGENT_MEMORY_CUSTOM_WEBHOOK",
      "secretEnv": "AGENT_MEMORY_CUSTOM_SECRET"
    }
  ]
}
JSON
```

Then export the actual secrets in your runtime environment (shell, CI secret, or container secret):

```bash
export AGENT_MEMORY_FEISHU_WEBHOOK="https://open.feishu.cn/open-apis/bot/v2/hook/XXXX"
export AGENT_MEMORY_FEISHU_SECRET="your-feishu-sign-secret"
export AGENT_MEMORY_SLACK_WEBHOOK="https://hooks.slack.com/services/T000/B000/XXXX"
export AGENT_MEMORY_DINGTALK_WEBHOOK="https://oapi.dingtalk.com/robot/send?access_token=XXXX"
export AGENT_MEMORY_DINGTALK_SECRET="SECxxxx"
```

---

## Verify & Send

1. **Read-only health check** (validates env var presence and official platform URL format without making HTTP requests):
   ```bash
   agent-memory doctor --full
   ```
2. **Dry-run preview** (returns sanitized host, signing status, and exact payload JSON without sending HTTP requests or consuming the daily send lock):
   ```bash
   agent-memory notify --connectors --dry-run <<'JSON'
   {"day":"2026-12-27","title":"Daily Memory Report","summary":"Daily candidates 2, proposals 1."}
   JSON
   ```
3. **Send daily report notification** (if `summary` is omitted, it is automatically generated from the local `reports/<day>.json` produced by `dream`):
   ```bash
   agent-memory notify --connectors <<'JSON'
   {"day":"2026-12-27","reportUrl":"https://docs.example.com/reports/2026-12-27"}
   JSON
   ```
   - Send to specific connectors only by adding `"connectors": ["team-feishu"]`.
   - Idempotent daily locks are written to `state/notify/<day>.<name>.status` (`0600`), preventing duplicate notifications on retries.

To disable all webhook connectors:
```bash
agent-memory setup --configure <<'JSON'
{"connectors":[]}
JSON
```

---

## Adding a Custom Plugin

Each webhook plugin under `plugins/` exports `meta`, `validateUrl`, `buildRequest`, and `checkResponse`. Copy [`plugins/feishu.cjs`](feishu.cjs) or [`plugins/slack.cjs`](slack.cjs), adjust the host validator and payload format, and register it in [`plugins/index.cjs`](index.cjs).
