# Flight Search Worker – Working Plan

## Objective
Build a robust Temporal-based flight search pipeline that queries vendors (Amadeus first, optional fallbacks), normalizes data, enriches metadata, converts prices to user currency, stores results in the backend, exposes status via API, and cleans up stale data.

## Current State (as of 2025-08-16)
- API: `src/server.ts` exposes `POST /search-travel` and `GET /workflow-status/:id` using `getTemporalClient()`.
- Temporal Client: `src/temporal/client.ts` uses `TEMPORAL_SERVER_ADDRESS` from env; lazy connection.
- Worker: `src/worker.ts` runs on task queue `start-travel-search` and loads `./workflows/workflows.ts`.
- Activities present:
  - `search-amadeus.ts` (Amadeus search via `services/amadeus`)
  - `enrich-flight-offers.ts` (backend enrichment)
  - `convert-prices.ts` (currency conversion using backend)
  - `store-and-notify.ts` (persist + notify)
  - `cleanup-results.ts` (stale cleanup)
- Data transformation: `transformers/amadeus-flight-transformer.ts` to unified model.
- Validation: `validators/flight-search-validator.ts` shapes/validates request.
- Config: `.env.example` includes Amadeus and backend settings, API port 4119.

## Gaps / Risks
- Worker `NativeConnection.connect` in `worker.ts` hardcodes address; prefer env like client.
- Fallback vendor (TBO) not implemented; docs exist in `01.plans/tbo.md` but no service/activity.
- README references `/start-workflow` and `exampleWorkflow`; API now uses `/search-travel` and `searchVendorsWorkflow` (docs drift).
- No rate limiting or input logging on API route.
- Lack of end-to-end tests and sample requests.
- Next/React deps present in `package.json` but unused here (could be intentional later or should be removed).

## Deliverables
- Temporal workflow `searchVendorsWorkflow` orchestrating:
  1) Search Amadeus → transform → enrich → convert → store → schedule cleanup
  2) On failure: optional fallback vendor(s)
- Vendor-agnostic types: ensure unified offer types in `src/types/` are complete.
- TBO integration (optional phase): SOAP/REST client, search activity, transformer.
- Operational hardening: env-driven worker address, retries, timeouts, logging, metrics.
- Documentation: updated README, API examples, env docs.

## Phased Plan

### Phase 1 – Stabilize current Amadeus flow
- Align docs and code
  - Update README to reflect `/search-travel` and status endpoint.
  - Add example request/response with `X-Currency` header.
- Config parity
  - Change `src/worker.ts` to read `TEMPORAL_SERVER_ADDRESS` from env (match client).
  - Validate required env at startup (API + worker).
- Workflow checks
  - Ensure `workflows.ts` calls activities in order: search → transform → enrich → convert → store → sleep(2h) → cleanup.
  - Add per-activity retry policies with exponential backoff.
- Observability
  - Add structured logging in API and activities (request IDs, workflowId, vendor, durations).
  - Emit counters/timers (console for now; adapter later).
- QA
  - Add sample curl and Postman collection.
  - Dry-run e2e locally with a test payload; verify backend calls.

Acceptance criteria
- Starting a search returns workflowId and status endpoint.
- Results are stored; backend notified; cleanup runs after delay.
- All networked steps have retries and log context.

### Phase 1b – Booking v1 (Flights only)
- **Scope**
  - Product: flights only (no hotel booking yet).
  - Vendor routing: use `item.vendor_name` strictly (`amadeus` first; `tbo`, `hotelbeds` reserved for future). If missing, fail the item early.
- **API (worker)**
  - `POST /book-travel` (auth: `X-Temporal-Token` like search). Returns `{ workflowId, statusEndpoint: "/booking-status/:id" }` immediately.
  - `GET /booking-status/:id` for workflow status (mirror `/workflow-status/:id`).
- **Backend callbacks**
  - Progress per item: `POST /api/consumer/bookings/progress` with `{ bookingId, itemId, product_type, status: "pending"|"in_progress"|"confirmed"|"failed", vendor_reference?, message? }`.
  - Completion: `POST /api/consumer/bookings/notify-complete` with `{ bookingId, finalStatus: "confirmed"|"partially_confirmed"|"failed" }`.
- **Workflow (`bookingWorkflow`)**
  - Input: `{ booking: { id, reference, currency, total_amount_minor, contact_info, items: [{ id, product_type, vendor_name, quantity, data }] } }`.
  - For each item (flight only in v1):
    - Validate essentials: `id`, `product_type`, `vendor_name`, `data` present; if not, emit progress `failed` and continue.
    - Emit progress `in_progress`.
    - Vendor booking (Amadeus):
      - Best-practice pre-book: revalidate/reprice offer using vendor’s price/availability API.
      - If price change or not available: emit `failed` with message.
      - If ok: create order/PNR (hold or issue per config). Capture `vendor_reference` (e.g., PNR/record locator).
    - Emit progress `confirmed` or `failed` with `vendor_reference` and message.
  - Aggregate final: if all confirmed → `confirmed`; if mix → `partially_confirmed`; if none → `failed`.
  - Notify completion via backend hook.
- **Policies**
  - Idempotency: use `workflowId = booking-{booking.id}`; dedupe per `item.id` inside workflow.
  - Retries: attach sane per-activity retries with exponential backoff; avoid auto-cancellation/compensation in v1 to reduce fraud risk (support-driven resolution).
  - Logging: structured logs with `workflowId`, `bookingId`, `itemId`, `vendor_name`, durations; mask PII from `contact_info.details`.
  - Cleanup: same delay as search for now; can be tuned later.
- **Deliverables (v1 booking)**
  - Worker routes: `/book-travel`, `/booking-status/:id`.
  - New workflow: `bookingWorkflow` with per-item vendor booking for flights (Amadeus).
  - Activities: `progressUpdateActivity`, `notifyCompleteActivity`, `book-amadeus-flight`.
  - Validators/types: `booking-validator` (envelope + items), `types/booking.ts` (request/confirmation models).
- **Acceptance criteria**
  - Posting to `/book-travel` returns a `workflowId` immediately.
  - For each item, backend receives at least two progress updates: `in_progress` and terminal `confirmed|failed` with optional `vendor_reference`.
  - Backend receives a final completion hook with accurate `finalStatus`.
  - Repricing/validation occurs before attempting booking; price changes lead to a clear `failed` message.

### Phase 2 – Fallback vendor (TBO) [optional]
- Client: implement TBO API client (`src/services/tbo.ts`) based on `01.plans/tbo.md`.
- Activity: `search-tbo.ts` with error handling and sane defaults.
- Transformer: `transformers/tbo-flight-transformer.ts` to unified types.
- Workflow: wrap search with try/catch; on Amadeus failure or empty results, try TBO.
- Tests: unit tests for transformer, smoke test for activity (mock).

Acceptance criteria
- If Amadeus fails/empty, TBO path produces results flowing through enrich/convert/store.

### Phase 3 – Hardening & DX
- Add rate limiting (e.g., token bucket) and basic input audit logs to API.
- Add end-to-end test harness (mock backend and vendor).
- Add health endpoint and worker liveness/readiness probes.
- Remove unused web deps or create a minimal UI if needed by roadmap.

## Implementation Tasks
- API
  - Review `server.ts` inputs, ensure `validateAndShapeFlightSearch()` covers headers/body.
  - Add request ID, log payload size and masked headers.
- Worker
  - Env-configure Temporal address; add graceful shutdown.
- Activities
  - Confirm batch sizing in `store-and-notify.ts` and backoff on 429/5xx.
  - Ensure `convert-prices.ts` uses decimal.js end-to-end.
  - Enrichment batches unique codes and stitches results deterministically.
- Workflow
  - Attach retry policies and timeouts per activity.
  - Use deterministic transformation functions in workflow code only.
- Docs
  - Update README, add `.env.example` notes for Amadeus and backend flag `AMADEUS_ENABLED`.

### Booking v1 (new tasks)
- API
  - Add `POST /book-travel` and `GET /booking-status/:id` with `X-Temporal-Token` auth.
- Worker/Workflow
  - Implement `bookingWorkflow` with per-item processing and aggregation.
  - Idempotency by `booking.id` and `item.id`.
- Activities
  - Implement `progressUpdateActivity` and `notifyCompleteActivity` that call backend hooks.
  - Implement `book-amadeus-flight` with reprice/validate then order creation.
- Validation/Types
  - Add `booking-validator.ts` and `types/booking.ts`.
- Observability
  - Structured logs and masking for booking flows; include workflow/item identifiers.

## Config
Required env (see `.env.example`):
- `TEMPORAL_SERVER_ADDRESS`
- `API_PORT`
- `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, `AMADEUS_BASE_URL`, `AMADEUS_ENABLED`
- `BACKEND_API_URL`, `BACKEND_TEMPORAL_CLIENT_TOKEN`

## Open Questions
- Should we implement TBO now or after Amadeus GA?
- Backend endpoints and auth finalized? Any rate limits we must honor?
- Retention window for cleanup (2h) acceptable?

## Timeline (suggested)
- Phase 1: 1–2 days
- Phase 2: 2–4 days
- Phase 3: 1–2 days
