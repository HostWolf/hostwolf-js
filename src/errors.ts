import type { ServerResizeErrorCode } from './types.js';

/**
 * Any non-2xx response, timeout or network failure from the Hostwolf Apps API.
 * `status` is 0 for network errors and timeouts.
 */
export class HostwolfAppsError extends Error {
    readonly status: number;
    /**
     * A short machine-readable code: the API's own `code` when it sends one,
     * otherwise derived from the status (`validation_failed`, `not_found`,
     * `unauthenticated`, `forbidden`, `conflict`, `rate_limited`,
     * `unavailable`, `server_error`, `bad_request`, `network_error`, `timeout`,
     * `confirm_required`: a paid or destructive change sent without `confirm: true`;
     * `capacity`: an order was refused because the region has no room, see `CapacityError`).
     */
    readonly code: string;
    /** Field errors on 422s: `{ field: ["message", ...] }`. */
    readonly errors: Record<string, string[]>;
    /** The parsed response body, if any. */
    readonly body: unknown;
    /** Seconds until the request is allowed again (from `Retry-After`), on 429/503s. */
    readonly retryAfter: number | null;
    /**
     * The Idempotency-Key the failed call was sent with, also one the SDK generated. After a timeout or a lost answer,
     * repeat the call with `{ idempotencyKey: err.idempotencyKey }` so it cannot order or create twice.
     */
    idempotencyKey?: string;

    constructor(status: number, message: string, extra: { code?: string | null; errors?: Record<string, string[]>; body?: unknown; retryAfter?: number | null } = {}) {
        super(message);
        this.name = 'HostwolfAppsError';
        this.status = status;
        this.code = extra.code ?? codeFor(status);
        this.errors = extra.errors ?? {};
        this.body = extra.body;
        this.retryAfter = extra.retryAfter ?? null;
    }

    static fromResponse(status: number, text: string, retryAfter: number | null = null): HostwolfAppsError {
        let body: any;
        try {
            body = JSON.parse(text);
        } catch {
            body = text || undefined;
        }
        // Laravel validation: {message, errors: {field: [..]}}; elsewhere {message} or {message, error}.
        const errors: Record<string, string[]> = {};
        if (body?.errors && typeof body.errors === 'object' && !Array.isArray(body.errors)) {
            for (const [k, v] of Object.entries(body.errors)) errors[k] = Array.isArray(v) ? v.map(String) : [String(v)];
        }
        // A change that would raise the bill (or overwrite data) without `confirm: true`: nothing was changed.
        if (body?.confirm_required === true) {
            const message = (typeof body.message === 'string' && body.message) || 'Send confirm: true to go ahead.';
            return new HostwolfAppsError(status, message, { code: 'confirm_required', errors, body, retryAfter });
        }
        // An order refused for lack of capacity (409): nothing was ordered, created or charged. Final: do not retry blindly.
        if (status === 409 && [body?.error, body?.code, body?.error_code].includes('capacity')) {
            const message = (typeof body.message === 'string' && body.message) || 'Capacity is full right now. Try again later or pick another region.';
            return new CapacityError(message, { errors, body, retryAfter });
        }
        const fieldText = Object.entries(errors)
            .map(([k, v]) => `${k}: ${v.join(' ')}`)
            .join('; ');
        let message = (typeof body?.message === 'string' && body.message) || (typeof body?.error === 'string' && body.error) || `HTTP ${status}`;
        if (typeof body?.message === 'string' && typeof body?.error === 'string' && body.error !== body.message && !/^[a-z][a-z0-9_]*$/.test(body.error)) message = `${body.message} ${body.error}`;
        // The field text is added to say which field; not when the message already says every one of its sentences (a 422 whose `message` is its only error).
        const said = Object.values(errors).flat().every((text) => message.includes(text));
        if (fieldText && !message.includes(fieldText) && !(said && Object.keys(errors).length === 1)) message = `${message} (${fieldText})`;
        if (typeof body === 'string' && status >= 500 && !body.trim().startsWith('<')) message = body.slice(0, 300);
        // The code is `code` where the API sends one, else the `error` string of the slices answers ({ error: 'starting', message, retry_after_s }).
        const code = typeof body?.code === 'string' ? body.code : typeof body?.error_code === 'string' ? body.error_code : typeof body?.error === 'string' && /^[a-z][a-z0-9_]*$/.test(body.error) ? body.error : null;
        if (retryAfter === null && typeof body?.retry_after_s === 'number' && body.retry_after_s >= 0) retryAfter = Math.ceil(body.retry_after_s);
        return new HostwolfAppsError(status, message, { code, errors, body, retryAfter });
    }

    /** A recognized resize refusal, or null for other errors. */
    get resizeErrorCode(): ServerResizeErrorCode | null {
        const codes: readonly string[] = ['restart_acknowledgement_required', 'replace_unavailable', 'paused_confirmation_required', 'price_changed', 'offer_changed', 'autoscaled_copy', 'size_not_in_place', 'resize_busy', 'downsize_disk_too_full', 'downsize_disk_unchecked'];
        const fromBody = typeof (this.body as { error_code?: unknown } | null)?.error_code === 'string' ? (this.body as { error_code: string }).error_code : '';
        const code = codes.includes(fromBody) ? fromBody : this.code;
        return codes.includes(code) ? code as ServerResizeErrorCode : null;
    }

    /** True when the API (or the SDK) refused a paid or destructive change because `confirm: true` was missing. */
    get isConfirmRequired() {
        return this.code === 'confirm_required';
    }
    /** The price the API quoted with a `confirm_required` answer, if any. */
    get quote(): Record<string, unknown> | null {
        const q = (this.body as any)?.quote;
        return q && typeof q === 'object' ? q : null;
    }
    /** Variables a database attach would have replaced (409 `conflict`): nothing was saved. */
    get conflicts(): string[] | null {
        const c = (this.body as any)?.conflicts;
        return Array.isArray(c) ? c.map(String) : null;
    }
    /** A free variable name to attach the database under instead, with a `conflict`. */
    get suggestedEnvKey(): string | null {
        const k = (this.body as any)?.suggested_env_key;
        return typeof k === 'string' ? k : null;
    }
    /**
     * True for a 422 `ha_requires_postgres_16` (`error_code` in the body): high availability was asked for a Postgres 17 database,
     * which cannot be converted. Nothing was ordered. The message says the way forward: create a new Postgres 16 database with
     * high availability and move the data into it (backup and restore, or pg_dump and pg_restore).
     */
    get isHaRequiresPostgres16() {
        return this.status === 422 && (this.body as { error_code?: unknown } | null)?.error_code === 'ha_requires_postgres_16';
    }
    /** True for a 409 `capacity` refusal (also see `CapacityError`): the region has no room right now; nothing was ordered or charged. */
    get isCapacity() {
        return this.code === 'capacity';
    }
    /**
     * True when repeating the same request later can work: a 429 (including `capacity_rate_limited`) or a 503 (`starting`, `capacity`, ...).
     * Wait `retryAfter` seconds when it is set and send the SAME Idempotency-Key. A 409 (`limit`, `capacity`) is never retryable: the team
     * cap or the budget has to change first. The client already retries these for you where that is safe (`maxRetries`).
     */
    get isRetryable() {
        return this.status === 429 || this.status === 503;
    }
    /** True for a 429 `capacity_rate_limited`: new capacity is limited right now (the hourly purchase cap); `retryAfter` is the seconds until the next slot. Nothing was created or charged; retry with the SAME idempotency key. */
    get isCapacityRateLimited() {
        return this.status === 429 && this.code === 'capacity_rate_limited';
    }
    /** True for a 503 `capacity_check_unavailable`: the account limits could not be checked just now. Nothing was ordered or charged; retry after `retryAfter` seconds with the SAME idempotency key. */
    get isCapacityCheckUnavailable() {
        return this.status === 503 && this.code === 'capacity_check_unavailable';
    }
    /** True for a 422 `no_worker_shape`: the order can never fit any machine type the platform runs (a platform configuration error, already alerted). Final: retrying cannot help. */
    get isNoWorkerShape() {
        return this.status === 422 && this.code === 'no_worker_shape';
    }
    /** True for a 503 `pricing_unavailable`: the price of the product is not available right now (the engine has no current price). Nothing was ordered or charged; retry after `retryAfter` seconds. `pricingReason` says why. */
    get isPricingUnavailable() {
        return this.status === 503 && this.code === 'pricing_unavailable';
    }
    /** The engine's reason for a `pricing_unavailable` answer (e.g. `cost_expired`, `unknown_price_key`), else null. */
    get pricingReason(): string | null {
        const r = (this.body as any)?.reason;
        return this.isPricingUnavailable && typeof r === 'string' ? r : null;
    }
    get isNotFound() {
        return this.status === 404;
    }
    get isRateLimited() {
        return this.status === 429;
    }
    get isValidation() {
        return this.status === 422;
    }
    get isUnauthorized() {
        return this.status === 401;
    }
}

/**
 * An order (app, database, VPS, database server, slice) was refused with 409 `capacity`: the chosen region has no room right now.
 * Nothing was ordered, created or charged, and the same Idempotency-Key can be sent again. `message` is ready to show.
 */
export class CapacityError extends HostwolfAppsError {
    /** The region that is full, as the order's `region` field spells it (null when the API did not say, e.g. the fleet-wide server limit). */
    readonly region: string | null;
    /** Regions that have room right now (`[]`: known none). Null when the API does not know; never guessed. */
    readonly regionsWithRoom: string[] | null;

    constructor(message: string, extra: { errors?: Record<string, string[]>; body?: unknown; retryAfter?: number | null } = {}) {
        super(409, message, { ...extra, code: 'capacity' });
        this.name = 'CapacityError';
        const body = (extra.body ?? {}) as any;
        this.region = typeof body.region === 'string' ? body.region : null;
        this.regionsWithRoom = Array.isArray(body.regions_with_room) ? body.regions_with_room.map(String) : null;
    }
}

function codeFor(status: number): string {
    switch (status) {
        case 0:
            return 'network_error';
        case 400:
            return 'bad_request';
        case 401:
            return 'unauthenticated';
        case 403:
            return 'forbidden';
        case 404:
            return 'not_found';
        case 409:
            return 'conflict';
        case 422:
            return 'validation_failed';
        case 429:
            return 'rate_limited';
        case 503:
            return 'unavailable';
        default:
            return status >= 500 ? 'server_error' : `http_${status}`;
    }
}
