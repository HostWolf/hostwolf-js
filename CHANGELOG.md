# Changelog

## 0.17.0

### Breaking

- `applications.migrate` is removed (the hosted API never offered it).
- `err.code` carries the API's `error_code` where it sends one, so code that compares the old value stops matching.

### Other changes

- `servers.create()`: a team without account credit gets an order that is **waiting for payment**; the pending server now carries `checkout_url`. Open it to pay; nothing is created before that.
- Ids of `.` or `..` are refused instead of reaching the parent resource.
- A cut or timed-out answer is a `HostwolfAppsError`; a web page or cut-off JSON is no longer returned as data. File transfers get ten minutes.
- Long waits survive a passing 429, 5xx or dropped connection. `databases.waitUntilReady` fails on status `error`.
- `deployments.deploy({ tag })` returns the queued deployments. `err.code` carries the API's `error_code`. `databases.upgrade` and `databases.move` take `executionMode: 'paused'`.
- Creating calls always send an Idempotency-Key, on Node 18 too. Printing the client no longer shows the token.
- Updating a variable without saying `is_literal` keeps its saved setting.
- `volumes.waitFor` waits for a pending restore and fails if that restore fails; an older failed restore does not fail later waits. Errors from calls that sent an Idempotency-Key carry it as `err.idempotencyKey`.

## 0.16.0

Read-only keys: `teams.token()` returns the calling key's abilities and `read_only`. `HostwolfAppsError.isRetryable` is true for a 429 or 503 and false for a 409.

## 0.15.2

First release on npm as `@hostwolf/sdk` (before this the SDK was only served from hostwolf.net, as `@hostwolf/apps-sdk`). Release notes for every version: <https://app.hostwolf.net/developers/changelog>.
