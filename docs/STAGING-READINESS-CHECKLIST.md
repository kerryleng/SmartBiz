# SmartBiz Phase 1 Staging Readiness Checklist

Branch: `phase1-prisma7-security`

This checklist is for a separate staging environment. It does not authorize a production merge, production database migration, or Render deployment.

## 1. Environment and isolation

- [ ] Create a separate Render staging Web Service from `phase1-prisma7-security`.
- [ ] Provision a dedicated staging PostgreSQL database; never point staging at production data.
- [ ] Configure staging-only `DATABASE_URL` and `BOT_TOKEN` as Render secrets.
- [ ] Create a separate Telegram staging bot through BotFather.
- [ ] Set staging Mini App URL to the staging HTTPS origin and configure the Telegram menu button.
- [ ] Confirm Node.js runtime satisfies the repository engine requirement (Node 20.19+).
- [ ] Confirm health endpoint responds at `/health`; confirm Mini App shell responds at `/app`.
- [ ] Run Prisma migrations and plan seed against staging database only.
- [ ] Confirm no production bot token, database URL, webhook, or polling process is reused.

## 2. Telegram device acceptance

Test using real Telegram clients on at least one Android device, one iOS device, and Telegram Desktop.

- [ ] Open the Mini App from the staging bot; verify Telegram identity is authenticated.
- [ ] Attempt direct browser access without Telegram initData; verify the app does not authenticate.
- [ ] Create a new merchant workspace; verify it appears in workspace selection.
- [ ] Switch between two test workspaces; verify data changes and never leaks between tenants.
- [ ] Create a product and customer; verify they appear in their lists after refresh.
- [ ] Create an order with multiple product lines and optional customer; verify server-calculated total.
- [ ] Adjust stock upward and downward; verify movement and quantity history.
- [ ] Attempt to reduce stock below zero; verify request is rejected and quantity remains unchanged.
- [ ] Edit profile as OWNER and ADMIN; verify STAFF and MANAGER cannot edit it.
- [ ] Verify completed sales metric changes only when order status is COMPLETED.
- [ ] Verify low-stock count follows configured thresholds.
- [ ] Verify layout, keyboard behavior, validation messages, and back navigation on small screens.
- [ ] Verify expired or inactive subscription receives a clear blocked response.

## 3. Security acceptance

- [ ] Telegram initData signature, auth_date freshness, and duplicate parameters are validated.
- [ ] All business routes derive tenant identity from verified Telegram identity and active membership.
- [ ] Cross-tenant product, customer, order, inventory, and booking references are rejected.
- [ ] STAFF is read-only; MANAGER can perform operational writes but cannot administer profile; OWNER/ADMIN can administer profile.
- [ ] All queries and mutations are scoped by authenticated `businessId`.
- [ ] Subscription expiry and entitlement schema fail closed.
- [ ] No client-provided businessId, role, subscription status, price, or order total is trusted.
- [ ] No payment screenshot or client assertion is treated as verified settlement.

## 4. Operational checks

- [ ] Confirm structured server errors are available without exposing secrets or personal data.
- [ ] Confirm graceful shutdown stops Telegram polling and closes database connections.
- [ ] Confirm backup and restore procedure for staging database.
- [ ] Confirm rollback procedure for application release and database migration.
- [ ] Review dependency audit artifact; resolve any newly introduced vulnerabilities.
- [ ] Record test date, Telegram client versions, device models, tester, and pass/fail evidence.

## 5. Release gates

- [ ] CI passes on the exact staging candidate commit.
- [ ] Database migration and seed complete on staging.
- [ ] Android, iOS, and Desktop acceptance checks pass.
- [ ] Tenant isolation and role matrix acceptance checks pass.
- [ ] Product owner explicitly approves production merge and deployment in a separate decision.

**Current boundary:** automated CI can verify application logic and disposable PostgreSQL integration behavior. Real Telegram device testing requires an explicitly approved staging deployment and cannot be claimed from CI alone.
