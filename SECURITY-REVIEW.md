# Tracehire Authentication and Ownership Review

**Scope:** Read-only review of authentication, D1 ownership checks, API routes, and the proposed Supabase Storage migration. No application code or deployment configuration was changed as part of the review.

## Finding

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `app/chatgpt-auth.ts`, `lib/server.ts` | 21–39; 8 | Standalone Worker trusts caller-supplied ChatGPT identity headers without independently verifying them; a caller who can reach it directly may impersonate another owner. | 8/10 |

The application reads `oai-authenticated-user-id` and email headers and treats their presence as authentication. The API layer uses that identity as the D1 owner. This relies on the documented ChatGPT hosting boundary to inject and protect those headers. If the Worker is directly exposed as a standalone public service, a caller may forge the headers and act as another owner. The README warns against placing the Worker behind an untrusted proxy.

## Current authentication and ownership

- `app/chatgpt-auth.ts` reads the ChatGPT-hosted identity headers and builds the application user identity. It does not independently verify a signed token or session.
- `lib/server.ts` calls that helper from `identity()` for API authentication. It also checks the origin on non-GET requests when an `Origin` header is present; this is not a replacement for authentication.
- `app/page.tsx` uses the same identity helper. The platform-owned sign-in and sign-out routes are not implemented as standalone authentication in this repository.
- D1 profile IDs and `owner` fields associate records with `userId`. Workspace, import, process, and candidate API routes use that identity and scope their queries by owner.
- With a trustworthy identity, candidate ID changes do not bypass the candidate owner query. With a forged owner identity, the same checks can be impersonated.
- No delete API endpoint was found in the reviewed API routes.

## Supabase Storage migration implications

The Storage migration can preserve the existing authentication architecture only while the application remains behind the trusted ChatGPT hosting boundary and the Worker cannot be reached around it. The Worker must authenticate and authorize each operation before using a privileged Supabase Storage key.

For a standalone public SaaS, do not expose the current header-based identity mechanism. A Supabase secret key in the Worker would make a forged identity capable of authorizing access to private stored candidate artifacts.

## Recommended standalone architecture

Supabase Auth can authenticate users while Cloudflare D1 remains the application database. The client should send an access token to the Worker. The Worker should verify the token signature and claims, derive identity only from the verified subject (`sub`), and never accept an owner ID supplied by the client.

Existing D1 owners use ChatGPT identities. Link existing accounts through an explicit, verified migration or account-linking flow; do not automatically match accounts by email. For Storage, keep the bucket private and the secret key server-only. Authorize every upload, read, download, or delete through the verified Worker identity and D1 ownership checks. Do not rely on object paths as authorization.

## Likely implementation files

- `app/chatgpt-auth.ts` and `lib/server.ts`: replace header-based trust with centralized verified identity.
- `app/page.tsx` and `app/workspace.tsx`: update sign-in and sign-out flow for standalone auth.
- `app/api/workspace/route.ts`, `app/api/import/route.ts`, `app/api/process/route.ts`, and `app/api/candidates/[id]/route.ts`: retain owner-scoped operations and apply the verified identity.
- `db/schema.ts` and a new Drizzle migration: support explicit mapping from verified auth identities to existing D1 owners, if required by the linking design.
- `cloudflare-env.d.ts`, `.env.example`, and `README.md`: document and type server-side auth configuration.
- Add authentication and ownership tests for invalid/expired tokens, forged headers, and cross-owner report, download, and update attempts.

## Safe sequence

1. Choose and implement a trusted standalone authentication boundary.
2. Verify tokens centrally and derive the owner only from verified identity.
3. Design and perform explicit account linking for existing D1 records.
4. Test that one account cannot access another account's records or files.
5. Migrate private Storage objects through authenticated Worker operations.
6. Verify object counts, integrity, and ownership checks before removing R2.

Do not expose the existing header-based identity mechanism directly on a standalone public Worker. Do not remove R2 until migrated objects and access controls have been verified.
