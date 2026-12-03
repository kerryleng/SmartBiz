# SmartBizBot Phase 1 — Database foundation

## Decision
Use one shared PostgreSQL database for all merchants. Every tenant-owned record carries a `businessId`. Application services must derive the active business from the authenticated Telegram user and their active `BusinessMember` membership; they must never trust a client-supplied business ID without checking membership and role.

## Data model
The initial Prisma schema covers:
- Telegram identities and business memberships
- Businesses and industry type
- Subscription plans and merchant subscriptions
- Product categories and products
- Business-scoped customer profiles
- Orders and immutable order-item snapshots
- Payment attempts and verification/settlement timestamps
- Inventory balances and movement history
- Administrative bookings

## Tenant isolation rules
1. Resolve the Telegram identity to an internal `User`.
2. Resolve the requested business through an active `BusinessMember` row.
3. Authorize the requested action against `MemberRole`.
4. Scope every tenant read, update and delete by the authorized `businessId`.
5. Include `businessId` in create operations from server-side authorization context, not from an untrusted request body.
6. Use composite unique keys and composite foreign keys where modeled to reduce accidental cross-tenant relationships.
7. Add automated negative tests: a member of Business A must not read, update, delete, attach or reference Business B records.
8. Do not expose raw database access to the Mini App.

## Payment safety
- A QR display or customer-uploaded screenshot is not proof of payment.
- Keep a payment in `PENDING` or `VERIFYING` until a trusted provider confirmation is received and validated.
- Record provider reference, verification time and settlement time separately.
- Do not assume a KHQR provider integration or merchant settlement arrangement exists until confirmed.

## Subscription safety
- Seed Free, Pro and Pro+ plan definitions in a later migration/seed step.
- Store entitlements as structured JSON initially; validate entitlement keys in server code and tests.
- The $5 early-adopter offer is represented by a merchant-specific agreed price, not by changing the standard Pro plan price.
- Do not activate paid access solely because a client reports successful payment.

## Industry scope
- Restaurant, online seller and clinic are business types on the same platform.
- Clinic Phase 1 supports administrative bookings and business operations only. No diagnosis, treatment recommendation or clinical-record module is included.

## Operational constraints
- Existing Telegram bot entry point and Render start command remain unchanged in this design-only commit.
- Database connection and migrations are not enabled in production by this commit.
- Before adding dependencies or connecting a live database, generate and validate the Prisma migration locally/CI, review environment-variable names, and test rollback/recovery.
