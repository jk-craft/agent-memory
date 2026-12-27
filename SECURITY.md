# Security Policy

## Threat Model & Built-in Protections

Agent Memory is designed as a **local-first, human-governed** memory store with strict defense-in-depth controls:

- **Zero Secrets in Config**: `config.json` stores only environment variable names (`webhookEnv`, `secretEnv`), never raw webhook URLs, tokens, or signing secrets.
- **PII & Credential Capture Guard**: Candidate memories and recall queries are checked against credential patterns, key material (`sk-`, `ghp_`, JWTs, PEM blocks), URLs, prompt-injection directives, and raw chat transcripts (`scripts/storage.cjs`).
- **No Sensitive Echo**: Security and validation exceptions never echo offending input text or local absolute paths.
- **Loopback-Only Web Workbench**: `scripts/ui.cjs` binds strictly to `127.0.0.1`, validates the `Host` header against DNS rebinding, enforces a per-session `X-CSRF-Token` on all `POST /api/*` routes, and serves a strict `Content-Security-Policy` (`default-src 'none'`).
- **SSRF-Hardened Plugins**: All IM/Webhook connectors require HTTPS, enforce official platform host/path allowlists, and block localhost, RFC 1918 private ranges, cloud metadata IPs (`169.254.169.254`), and IPv6 loopback/ULA/link-local addresses.
- **Symlink & Integrity Guards**: Storage operations refuse symlink traversal (`O_NOFOLLOW` / `lstatSync`), verify SHA-256 snapshot fingerprints, and never silently fall back to corrupted indices.

---

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via **GitHub Security Advisories** (Repository → **Security** → **Advisories** → **Report a vulnerability**) with:
1. Affected file(s) and reproduction steps
2. Impact assessment (e.g., SSRF, secret leak, path traversal, CSRF bypass)
3. Suggested mitigation (if available)

We aim to acknowledge reports within 48 hours and coordinate a patched release before public disclosure.
