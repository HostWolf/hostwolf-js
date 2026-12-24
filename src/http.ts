import { HostwolfAppsError } from './errors.js';

export interface HostwolfAppsOptions {
    /** An API token from the console: Keys & Tokens → API tokens (`<id>|<secret>`). */
    token: string;
    /** Console origin. Defaults to https://console.hostwolf.net. */
    baseUrl?: string;
    /** Per-request timeout in ms (default 30 000). */
    timeoutMs?: number;
    /** Retries for 429 and, on GET, 502/503/504 and failed connections (default 2). */
    maxRetries?: number;
    /**
     * Longest `Retry-After` the client waits out by itself (default 10 000 ms).
     * Longer waits fail at once with `error.retryAfter` set.
     */
    maxRetryWaitMs?: number;
    /** Sent as Accept-Language, so API error messages come back in that language (en, de, fr, es, fi). */
    language?: string;
    /** Custom fetch, e.g. for proxies or tests. */
    fetch?: typeof fetch;
    userAgent?: string;
}

export interface RequestOptions {
    query?: Record<string, string | number | boolean | readonly string[] | null | undefined>;
    /** JSON body. */
    body?: unknown;
    /** Extra headers (e.g. Idempotency-Key). */
    headers?: Record<string, string>;
    timeoutMs?: number;
    /** Retry a non-GET request on 502/503/504 too (only for idempotent calls). */
    idempotent?: boolean;
    /** Send these bytes as the body instead of JSON (a file upload), with `contentType`. */
    rawBody?: string | Uint8Array;
    contentType?: string;
    /** Return the answer's bytes (a Uint8Array) instead of parsing it. */
    bytes?: boolean;
}

/** A page of a page-numbered list (e.g. audit events). */
export interface Page<T> {
    data: T[];
    page: number;
    perPage: number;
    total: number | null;
    lastPage: number | null;
}

/** Package version, injected at build time. */
export const SDK_VERSION: string = typeof __SDK_VERSION__ !== 'undefined' ? __SDK_VERSION__ : '0.0.0-dev';

export const DEFAULT_BASE_URL = 'https://console.hostwolf.net';

const RETRY_STATUS = new Set([502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpClient {
    readonly baseUrl: string;
    readonly #token: string;
    private readonly timeoutMs: number;
    private readonly maxRetries: number;
    private readonly maxRetryWaitMs: number;
    private readonly fetchImpl: typeof fetch;
    private readonly userAgent: string;
    private readonly language?: string;

    constructor(opts: HostwolfAppsOptions) {
        if (!opts?.token) throw new Error('Hostwolf Apps: token is required (create one in the console under Keys & Tokens → API tokens)');
        this.#token = opts.token.trim();
        this.baseUrl = (opts.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '').replace(/\/api\/v1$/, '');
        const base = new URL(this.baseUrl);
        if (base.username || base.password || base.search || base.hash || !(base.protocol === 'https:' || (base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))) throw new Error('Hostwolf Apps: base URL must use HTTPS (HTTP is allowed only for localhost)');
        this.timeoutMs = opts.timeoutMs ?? 30_000;
        this.maxRetries = opts.maxRetries ?? 2;
        this.maxRetryWaitMs = opts.maxRetryWaitMs ?? 10_000;
        this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
        this.userAgent = opts.userAgent ?? `hostwolf-sdk-js/${SDK_VERSION}`;
        this.language = opts.language;
    }

    /** Never echo the bearer token back in an error (a short test token is left alone: replacing one letter would garble the text). */
    private scrub(text: string): string {
        return this.#token.length >= 8 ? text.split(this.#token).join('<token>') : text;
    }

    url(path: string, query?: RequestOptions['query']): string {
        const u = new URL(this.baseUrl + '/api/v1' + path);
        for (const [k, v] of Object.entries(query ?? {})) {
            if (v === undefined || v === null) continue;
            if (Array.isArray(v)) {
                for (const item of v) {
                    if (item === undefined || item === null || item === '') continue;
                    u.searchParams.append(k, String(item));
                }
                continue;
            }
            u.searchParams.set(k, typeof v === 'boolean' ? String(v) : String(v));
        }
        return u.toString();
    }

    async request<T = any>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
        try {
            return await this.attempts<T>(method, path, opts);
        } catch (err) {
            // The caller needs the key to repeat the call without doing it twice, also when the SDK generated it.
            const key = opts.headers?.['Idempotency-Key'];
            if (key && err instanceof HostwolfAppsError) err.idempotencyKey = key;
            throw err;
        }
    }

    private async attempts<T>(method: string, path: string, opts: RequestOptions): Promise<T> {
        const headers: Record<string, string> = {
            Authorization: `Bearer ${this.#token}`,
            Accept: 'application/json',
            'User-Agent': this.userAgent,
            ...(this.language ? { 'Accept-Language': this.language } : {}),
            ...opts.headers,
        };
        let body: BodyInit | undefined;
        if (opts.rawBody !== undefined) {
            headers['Content-Type'] = opts.contentType ?? 'application/octet-stream';
            body = opts.rawBody as BodyInit;
        } else if (opts.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(opts.body);
        }
        const canRetry = method === 'GET' || method === 'HEAD' || !!opts.idempotent;

        const url = this.url(path, opts.query);
        for (let attempt = 0; ; attempt++) {
            let res: Response;
            try {
                res = await this.fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(opts.timeoutMs ?? this.timeoutMs), redirect: 'error' });
            } catch (err: any) {
                // Retry failed connections, not timeouts: a slow endpoint would
                // only make the caller wait several timeouts in a row.
                const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
                if (canRetry && !timedOut && attempt < this.maxRetries) {
                    await sleep(500 * 2 ** attempt * (0.5 + Math.random() * 0.5));
                    continue;
                }
                throw new HostwolfAppsError(0, timedOut ? 'Request timed out' : `Network error: ${this.scrub(String(err?.message ?? err))}`, {
                    code: timedOut ? 'timeout' : 'network_error',
                });
            }

            const afterHeader = res.headers.get('retry-after');
            const after = Number(afterHeader);
            const dateWait = afterHeader ? (Date.parse(afterHeader) - Date.now()) / 1000 : NaN;
            const retryAfter = afterHeader && Number.isFinite(after) && after >= 0 ? after : Number.isFinite(dateWait) ? Math.max(0, Math.ceil(dateWait)) : null;
            const waitMs = retryAfter !== null ? retryAfter * 1000 : 1000 * 2 ** attempt * (0.5 + Math.random() * 0.5);
            const retryable = res.status === 429 || (canRetry && RETRY_STATUS.has(res.status));
            if (retryable && attempt < this.maxRetries && waitMs <= this.maxRetryWaitMs) {
                await res.body?.cancel().catch(() => {});
                await sleep(waitMs);
                continue;
            }

            // The body is read under the same rules: a cut connection or a timeout while reading is an error of this class too.
            let data: Uint8Array | null = null;
            let text = '';
            try {
                if (opts.bytes && res.ok) data = new Uint8Array(await res.arrayBuffer());
                else text = await res.text();
            } catch (err: any) {
                const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
                if (canRetry && !timedOut && attempt < this.maxRetries) {
                    await sleep(500 * 2 ** attempt * (0.5 + Math.random() * 0.5));
                    continue;
                }
                throw new HostwolfAppsError(0, timedOut ? 'Request timed out' : 'Network error: the answer was cut off', { code: timedOut ? 'timeout' : 'network_error' });
            }
            if (data) return data as T;
            if (!res.ok) throw HostwolfAppsError.fromResponse(res.status, this.scrub(text), retryAfter);
            if (!text) return undefined as T;
            try {
                return JSON.parse(text) as T;
            } catch {
                // Plain text is a real answer for some calls; a web page or cut-off JSON is not.
                const type = res.headers.get('content-type') ?? '';
                if (/json|html/i.test(type)) throw new HostwolfAppsError(res.status, `The API answered with ${/html/i.test(type) ? 'a web page' : 'incomplete JSON'} instead of data.`, { code: 'bad_response' });
                return text as T;
            }
        }
    }

    /**
     * GET an absolute signed link (such as an export's `download_url`) WITHOUT the bearer token: the signature in the
     * URL is the credential, so the token never goes to a link the API handed out. Same HTTPS rule as the base URL,
     * no redirects, no retries (a signed link is single-purpose). Resolves with the open response; non-2xx throws.
     */
    async openSigned(link: string, opts: { timeoutMs?: number } = {}): Promise<Response> {
        let u: URL;
        try {
            u = new URL(link);
        } catch {
            throw new HostwolfAppsError(0, 'The download link is not a valid URL.', { code: 'bad_request' });
        }
        if (u.username || u.password || !(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))) {
            throw new HostwolfAppsError(0, 'The download link must use HTTPS (HTTP is allowed only for localhost).', { code: 'bad_request' });
        }
        let res: Response;
        try {
            res = await this.fetchImpl(u.toString(), { method: 'GET', headers: { 'User-Agent': this.userAgent }, signal: AbortSignal.timeout(opts.timeoutMs ?? this.timeoutMs), redirect: 'error' });
        } catch (err: any) {
            const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
            throw new HostwolfAppsError(0, timedOut ? 'Request timed out' : `Network error: ${this.scrub(String(err?.message ?? err))}`, { code: timedOut ? 'timeout' : 'network_error' });
        }
        if (!res.ok) throw HostwolfAppsError.fromResponse(res.status, this.scrub(await res.text()), null);
        return res;
    }

    get<T = any>(path: string, opts?: RequestOptions) {
        return this.request<T>('GET', path, opts);
    }
    post<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
        return this.request<T>('POST', path, { ...opts, body });
    }
    put<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
        return this.request<T>('PUT', path, { ...opts, body });
    }
    patch<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
        return this.request<T>('PATCH', path, { ...opts, body });
    }
    delete<T = any>(path: string, opts?: RequestOptions) {
        return this.request<T>('DELETE', path, opts);
    }

    /** GET a Laravel-paginated list (`?page=&per_page=`). */
    async page<T>(path: string, query: RequestOptions['query'] = {}): Promise<Page<T>> {
        const json: any = await this.get(path, { query });
        if (Array.isArray(json)) return { data: json, page: 1, perPage: json.length, total: json.length, lastPage: 1 };
        return {
            data: json?.data ?? [],
            page: Number(json?.current_page ?? query.page ?? 1),
            perPage: Number(json?.per_page ?? query.per_page ?? 0),
            total: typeof json?.total === 'number' ? json.total : null,
            lastPage: typeof json?.last_page === 'number' ? json.last_page : null,
        };
    }

    /** Iterate every item of a Laravel-paginated list. */
    async *paginate<T>(path: string, query: RequestOptions['query'] = {}): AsyncGenerator<T> {
        for (let page = 1; ; page++) {
            const p = await this.page<T>(path, { ...query, page });
            yield* p.data;
            if (!p.data.length || (p.lastPage !== null ? page >= p.lastPage : p.data.length < p.perPage)) return;
        }
    }
}

/** Collect an async iterable into an array. */
export async function collect<T>(it: AsyncIterable<T>, limit = Infinity): Promise<T[]> {
    const out: T[] = [];
    if (limit <= 0) return out;
    for await (const x of it) {
        out.push(x);
        if (out.length >= limit) break;
    }
    return out;
}

/**
 * Iterate a skip/take list (e.g. an application's deployments) page by page.
 * `fetchPage` returns one page; iteration stops at a short page or `total`.
 */
export async function* paginateOffset<T>(
    fetchPage: (skip: number, take: number) => Promise<{ items: T[]; total?: number | null }>,
    pageSize = 20
): AsyncGenerator<T> {
    for (let skip = 0; ; skip += pageSize) {
        const { items, total } = await fetchPage(skip, pageSize);
        yield* items;
        if (items.length < pageSize || (typeof total === 'number' && skip + items.length >= total)) return;
    }
}
