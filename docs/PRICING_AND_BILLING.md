# SmartBiz pricing, entitlements and billing

## Standard plans

| Plan | Monthly | Annual | Primary use |
|---|---:|---:|---|
| Free | USD 0 | USD 0 | Basic merchant operations |
| Pro | USD 9 | USD 90 | CRM, campaigns, loyalty and analytics |
| Pro+ | USD 29 | USD 290 | Pro features plus advanced analytics and automated retention |

Initial server-enforced quotas: Free has 50 products and 500 customers; Pro has 1,000 products, 10,000 customers and 30 campaign drafts per calendar month; Pro+ has 10,000 products, 100,000 customers and 200 campaign drafts per calendar month. These are configuration defaults stored in plan entitlements and can be revised.

## Early-adopter offer

The first 100 eligible paying merchants who request Pro monthly billing may reserve Pro at USD 5 per month. A reservation is held for 48 hours while its invoice is pending and released when that invoice expires. The protected amount is stored as Subscription.priceAtSignup and applied to subsequent monthly Pro invoices while the subscription remains continuously active. The offer does not apply to Pro+ or annual billing.

## Billing workflow

1. An owner/admin creates a Pro or Pro+ invoice from the Billing tab.
2. SmartBiz creates a 48-hour pending invoice and displays configured payment instructions.
3. The merchant submits the transfer reference; this does not activate paid access.
4. A SmartBiz operator verifies the transfer against the bank/KHQR account outside the application.
5. The operator calls the platform verification endpoint using the server-only SMARTBIZ_BILLING_ADMIN_TOKEN. The submitted reference must match the invoice.
6. Successful verification marks the invoice PAID and activates the plan for one month or one year.

This is an assisted/manual payment flow, not an integrated KHQR, bank or card gateway. No client request can mark an invoice paid.

## Operations and guardrails

- Configure SMARTBIZ_BILLING_ADMIN_TOKEN and SMARTBIZ_PAYMENT_INSTRUCTIONS in Render before using the workflow.
- Keep the billing admin token out of the Mini App, Telegram messages, logs and repository.
- Feature flags and limits are enforced server-side; the Mini App is not the security boundary.
- Cancellation is scheduled for the end of the paid period. Access remains active through that period.
- Renewals require a new invoice and server-verified payment; automated recurring charges are not implemented.
- Upgrades activate after invoice verification. No prorated credit is calculated for unused time on the previous plan.
- The USD 5 offer is only for Pro monthly invoices; no annual discount is offered.
