# Surprising Wallet Web

Public product site and operational Console for [Surprising Wallet](https://github.com/lilaizhencn/surprising-wallet).

Built with React 19, Ant Design 6, Vite 8, TypeScript, and Cloudflare Workers Assets.

## Console Capabilities

- **Tenants & Access**: Platform tenant lifecycle, API key scopes & one-time secrets, IPv4/IPv6 allowlists, and tenant audit logs.
- **Chains & Tokens**: Multi-chain wallet configuration with on-chain token metadata inspection (auto-fetching symbol, decimals, and contract details from RPC).
- **Addresses & Assets**: Deterministic address allocation, lifecycle management, and tenant aggregate asset views.
- **Deposits & Withdrawals**: Deposit tracking, Console withdrawal creation, principal vs. Gas fee settlement visibility, and idempotent retry/closure handling.
- **Withdrawal Approvals**: Multi-party approval queue (`/console/approvals`) and independent administrator policy/reviewer management (`/console/approval-settings`) backed by `wallet-approval`.
- **Webhooks**: Endpoint creation, signature verification, activation, health monitoring, delivery logs, and manual retries.

> The wallet does not manage tenant end-users. Tenants pass their own opaque customer/account identifier when allocating addresses or initiating withdrawals.

## Local Development

**Requirements**: Node.js `>= 20.19` and `pnpm 11`.

```bash
pnpm install
pnpm dev
```

The dev server runs at `http://127.0.0.1:5173` and proxies `/custody` to `http://127.0.0.1:8002`.

## Configuration

Copy `.env.example` to `.env.production` for standalone deployments:

```bash
cp .env.example .env.production
```

| Variable | Description |
| --- | --- |
| `VITE_CUSTODY_API_BASE` | Public HTTPS origin of `wallet-api`. Leave empty only when served behind a same-origin reverse proxy for `/custody`. Never put secrets here—it is bundled into client JS. |
| `VITE_CUSTODY_ENVIRONMENT` | Display badge label only (e.g. `Production`, `Staging`); does not control backend network routing. |
| `VITE_APPROVAL_ORIGIN` | Public HTTPS origin of the approval proxy/UI. |

## Verification & Deployment

```bash
pnpm test
pnpm typecheck
pnpm build
```

Deploy to Cloudflare Workers Assets:

```bash
pnpm deploy
```

**Production notes**:
- Route unknown paths to `index.html` (SPA mode).
- Add the exact Console origin to the backend `SW_CUSTODY_CORS_ORIGINS` setting.
- Forward `/approval/v1/*` to `wallet-approval` and block public access to `/approval/service/*`.
