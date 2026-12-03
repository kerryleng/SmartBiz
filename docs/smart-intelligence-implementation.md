# Smart Intelligence Center — implementation plan

Status: approved for staged implementation
Base branch: phase1-prisma7-security
Production: unchanged; all work must be validated in staging before release.

## Product scope

Deliver one category-aware Smart Intelligence Center with:
1. Smart Alerts: in-app notification center and optional Telegram delivery for business events.
2. Smart Reports: consolidated performance reporting, existing review/booking intelligence, customer/product/service insights, and actionable recommendations.
3. AI Business Advisor: explainable recommendations grounded in measured business data; no fabricated metrics or unsupported claims.
4. Progressive automation: suggested actions first; sending campaigns or changing business data always requires an authorized user action.

## Phase 1 — reliable Smart Alerts

### Events
- ORDER_CREATED
- ORDER_STATUS_CHANGED (including cancellation)
- PAYMENT_VERIFIED
- BOOKING_CREATED
- BOOKING_STATUS_CHANGED (including cancellation/no-show)
- CUSTOMER_CREATED
- INVENTORY_LOW (only for businesses with inventory enabled)
- INVENTORY_OUT (only for businesses with inventory enabled)
- REVIEW_CREATED (only when a review source is implemented)

Only emit events when the underlying business operation has committed successfully. Do not emit duplicate events for retries or repeated status updates.

### Delivery channels
- In-app notification center: enabled by default.
- Telegram: merchant/member opt-in; use the existing SmartBiz bot and the authenticated user's Telegram identity. Never ask merchants to create their own bot.
- Email: reserved for a later phase; do not expose an inactive email control.

### Preferences and controls
- Per-business, per-member settings with role-aware access.
- Master Smart Alerts switch and per-event toggles.
- Per-channel toggles, quiet hours, timezone, language preference.
- Business-category defaults: service/clinic focuses on bookings; restaurant/online seller focuses on orders and payments; inventory alerts only where stock tracking is enabled.
- Test Telegram notification, connection status, delivery history, retry visibility.
- Telegram linking must be explicit and verified; do not infer a chat destination from a customer's Telegram link or marketing opt-in.

### Reliability and security
- Persist event/outbox records transactionally with the business operation.
- Process deliveries asynchronously with bounded retries and backoff.
- Idempotency key per event + recipient + channel.
- Record delivery status, attempts, timestamps, and safe error codes; never store bot tokens or expose secrets.
- Enforce businessId scoping and membership authorization on every read/write.
- A notification failure must never roll back an order, booking, or payment.
- Quiet hours suppress non-critical alerts; critical operational alerts follow explicit preference policy.
- Escape user-provided text before Telegram HTML/Markdown formatting, or send plain text.

## Phase 2 — Smart Reports

Create a unified reports surface while reusing existing analytics endpoints and booking-intelligence calculations. Report windows: today, 7 days, 30 days, and custom range where supported.

Category-aware report families:
- Common: revenue, orders/bookings, average transaction value, payment status, new/repeat customers, period-over-period change.
- Restaurant: best-selling menu items, day/time demand, basket combinations when item data supports it.
- Retail/online seller: top/slow-moving products, inventory exposure, repeat purchases.
- Service/clinic: booking utilization, service demand, cancellations, no-shows, repeat bookings and capacity.
- Other: only metrics supported by recorded transactions; clearly show unavailable data.

All monetary reports must group by currency rather than sum USD and KHR. Profit must not be displayed unless cost data is complete and reliable. Show sample sizes, date range, timezone, and data limitations.

## Phase 3 — AI Business Advisor

Start with deterministic, explainable recommendations generated from verified aggregates. Each recommendation includes:
- insight title and evidence;
- confidence/data sufficiency;
- expected opportunity stated as an estimate, not a promise;
- recommended next action and link to the relevant SmartBiz screen.

Do not call a generative model for every event. Run analysis on report refresh/scheduled cadence and cache by business + period + data version. Add model-backed narrative only after an approved provider, privacy controls, budget limits, and evaluation tests are configured. Never send personal customer data to an external model unless the data handling and consent basis are explicitly approved.

## Phase 4 — Smart Automation

Introduce reminders, reactivation and campaign suggestions. Keep all customer marketing consent rules intact. Suggestions may be prepared automatically, but external messages/campaigns require user confirmation and must respect opt-in, frequency caps and unsubscribe controls.

## Navigation and UX

- Add a single Smart Intelligence entry point in the business workspace.
- Home dashboard: compact alert summary, key report KPIs, and top actionable insights.
- Smart Alerts settings: one clear master switch, event toggles, channel controls, quiet hours, test delivery, and recent delivery status.
- Hide unsupported event controls for a business category; do not show inventory controls for service/clinic businesses.
- Telegram connection UX should clearly distinguish the merchant's own operator account from customer marketing Telegram links.
- Add notification badge/count and mark-as-read controls.
- Maintain existing mobile/Telegram Mini App visual language and accessible labels.

## Implementation sequence and acceptance gates

1. Schema + migration: preferences, notification records, event outbox, delivery attempts; tenant-safe unique keys and indexes.
2. Backend service: event enqueue, worker, idempotent in-app and Telegram delivery; failure isolation and retries.
3. Event hooks: orders, payments, bookings, customer creation, inventory threshold transitions.
4. API: read/update preferences, list/mark notifications, delivery history, send test message; tenant role and subscription checks.
5. Mini App UI: Smart Intelligence home surface and settings, category-aware controls, Telegram test/connection state.
6. Reports consolidation and explainable recommendations.
7. Tests: unit, API authorization, cross-tenant isolation, duplicate event, retry, quiet hours, disabled channel, Telegram unavailable, category defaults, multi-currency, and end-to-end staging smoke tests.

Do not merge to production until all tests pass, staging migration is applied, a real merchant account verifies Telegram delivery on a real device, and the owner approves the release.

## Explicit exclusions for initial release

- No automatic campaign sending.
- No customer-facing order/booking notifications from this merchant-alert feature.
- No email UI until a real email delivery provider is configured.
- No claims of AI prediction where the underlying sample is insufficient.
- No production schema migration or production deployment during staging implementation.


## Implementation progress — December 3, 2026

Completed on `feature/smart-intelligence-center`:
- Added tenant-scoped preferences, notification inbox, and outbox models with migrations 0013 and 0014.
- Added background outbox processing with retry/backoff, stale-processing recovery, recipient idempotency, quiet hours using the business timezone, and Khmer alert titles.
- Added tenant-scoped preference, inbox, mark-read, Telegram test, and Smart Reports APIs.
- Added event hooks for order creation/status, verified payments, booking creation/status, customer creation, and low-stock threshold crossings.
- Added Mini App Smart Alerts settings, notification inbox, and Smart Reports screens with service-vs-commerce category-aware event controls.
- Added automated worker tests and included them in the standard test command.
- Added CI trigger coverage for this feature branch.

Remaining release gates:
- Confirm the latest branch head passes the full CI workflow after the final code changes.
- Apply migrations and verify Telegram delivery from a real merchant account on the staging environment.
- Verify mobile UI and tenant isolation in staging.
- Review plan entitlements for Telegram delivery before enabling it broadly.
- Keep production unchanged until the owner explicitly approves release.
