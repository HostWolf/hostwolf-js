import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { HostwolfAppsError } from './errors.js';
import { paginateOffset, type HttpClient, type Page } from './http.js';
import type {
    Incident,
    AccountExport,
    AccountExportScope,
    ServerPowerOperation,
    ServerPowerConfirmation,
    BillingSummary,
    CommandRun,
    AddCustomDomainInput,
    CustomDomainVerificationRecord,
    PageOptions,
    AttachDatabaseOptions,
    Application,
    ApplicationArchivedLogs,
    ApplicationDestination,
    ApplicationMetrics,
    ApplicationUsage,
    AuditEvent,
    Autoscaling,
    AutoscalingPolicy,
    EmailNotificationPreferences,
    ScalingSignal,
    CreateDockerfileApplication,
    CreateDockerImageApplication,
    CreatedApplication,
    CreateGitApplication,
    CreatePrivateDeployKeyApplication,
    CreatePrivateGithubAppApplication,
    CreateStorageInput,
    Deployment,
    DeploymentLogLine,
    Destination,
    DeployResult,
    Environment,
    EnvironmentVariable,
    EnvVarInput,
    ConfirmOptions,
    CreateSliceInput,
    CreateSliceVolumeInput,
    ImportSliceImageInput,
    ListSlicesQuery,
    Slice,
    SliceBuild,
    SliceCreateOptions,
    SliceStartingOptions,
    SliceEndpoint,
    SliceEventPage,
    SliceEventsQuery,
    SliceExec,
    SliceExecInput,
    SliceExportResult,
    SliceFileEntry,
    SliceImage,
    SliceImageList,
    SliceImageStorage,
    SliceImageRecord,
    SliceImportResult,
    SliceLimits,
    SliceLimitsChange,
    SliceWorkspace,
    SliceWorkspacePage,
    SliceListPage,
    SliceLogEntry,
    SliceLogPage,
    SliceMutationOptions,
    SliceSignal,
    SliceSizeInfo,
    SlicePricing,
    SliceTicket,
    SliceUsageSummary,
    SliceVolume,
    SliceVolumeGrowQuote,
    StartSliceBuildInput,
    CreateVolumeInput,
    CustomDomain,
    ManagedDatabase,
    ManagedDatabaseCatalog,
    ManagedDatabaseConnection,
    ManagedDatabaseMoveQuote,
    ManagedDatabaseUpgradeQuote,
    ManagedDatabaseMoveResult,
    ManagedDatabaseOperation,
    ManagedDatabaseMetrics,
    ManagedDatabaseMetricsRange,
    ManagedDatabaseSlowQueries,
    ManagedDatabaseSlowQuerySettings,
    ManagedDatabaseSlowQueryTrackingEnabled,
    ManagedDatabasePasswordReset,
    ManagedDatabaseUserRole,
    ManagedDatabaseUserSecret,
    ManagedDatabaseUsers,
    ManagedDatabaseHa,
    ManagedDatabaseHaChange,
    ManagedDatabaseHaQuote,
    ManagedDatabaseTrustedSources,
    SetTrustedSourcesInput,
    MoveTarget,
    Regions,
    ServerTraffic,
    ServerResizeQuote,
    ServerResizeOperation,
    TeamTraffic,
    Volume,
    VolumeBackup,
    VolumeOffer,
    Message,
    Project,
    PurchasedServer,
    QueuedDeployment,
    Server,
    ServerDomains,
    ServerMetrics,
    ServerResource,
    ServerDeleteResult,
    SharedEnvironmentVariable,
    Storage,
    StorageList,
    Team,
    TeamApiToken,
    TeamInvitation,
    TeamMember,
    Me,
    TokenInfo,
    TeamMemberRole,
    TeamRole,
    VolumeBackupSchedule,
    VolumeBackupScheduleResult,
    AutoRecharge,
    AutoRechargeInput,
    CreateServerInput,
    CreateVpsInput,
    CreditBalance,
    CreditLedger,
    LimitRequest,
    LimitRequestInput,
    Limits,
    CreditTopUp,
    BillingInvoicePage,
    PrivateNetwork,
    ProductionAlerts,
    ProductionAlertsInput,
    ServerCheckout,
    ServerOrder,
    ServerSettingsInput,
    SpendAlerts,
    SpendAlertsInput,
    SpendSummary,
    WebhookDelivery,
    TeamEventPage,
    WebhookDeliveryPage,
    Firewall,
    FirewallState,
    LogDrainInput,
    LogDrainSettings,
    VpsActionResult,
    VpsBackups,
    VpsPowerAction,
    AbuseCase,
    AnyAbuseCase,
    AbuseCaseList,
    AckAbuseCaseInput,
    ResolveAbuseCaseInput,
    SliceAbuseType,
    SliceAbuseCase,
    WebhookInput,
    WebhookSettings,
    VpsSnapshot,
    VpsSnapshotList,
    VpsRdnsList,
    VpsMetrics,
    VpsMetricsRange,
    TeamSshKey,
    TeamSshKeyList,
    AddTeamSshKeyInput,
    VpsSshKeyList,
    AddVpsSshKeyInput,
    Worker,
    WorkerList,
    WorkerCreateInput,
    ScheduledJob,
    ScheduledJobInput,
    ScheduledJobExecution,
} from './types.js';
import type { ServerSize } from './types.js';
import { METRICS_INCLUDES, PRODUCTION_ALERT_EVENTS, VPS_ALERT_EVENTS } from './types.js';
import type { MetricsInclude } from './types.js';
import type { ApplicationTag, GithubAppSummary, PreviewDeployment } from './types.js';

/** One path segment. `.` and `..` would be collapsed by the URL and turn a small delete into deleting the parent. */
const enc = (value: string | number): string => {
    const s = String(value);
    if (s === '.' || s === '..') throw new HostwolfAppsError(0, `"${s}" is not a valid id.`, { code: 'bad_request' });
    return encodeURIComponent(s);
};

/** A read inside a long wait: one dropped connection, 429 or 5xx does not end a wait for work that goes on. Five in a row do. */
async function patient<T>(read: () => Promise<T>): Promise<T> {
    for (let failures = 1; ; failures++) {
        try {
            return await read();
        } catch (err) {
            const passing = err instanceof HostwolfAppsError && (err.status === 429 || err.status >= 500 || ['network_error', 'timeout'].includes(err.code));
            if (!passing || failures >= 5) throw err;
            await new Promise((r) => setTimeout(r, Math.min((err as HostwolfAppsError).retryAfter ?? failures, 30) * 1000));
        }
    }
}

/** File transfers (up to 64 MiB and account exports) get ten minutes, not the client's request timeout. */
const FILE_TIMEOUT_MS = 10 * 60_000;

/**
 * The `include` query of a metrics read: the wanted histories, comma-separated, in the caller's order. A value outside
 * `allowed`, a repeated one or a pre-joined string is refused here, before the request (the API would answer 400).
 */
function includeQuery(wanted: MetricsInclude | MetricsInclude[] | undefined, allowed: readonly MetricsInclude[]): string | undefined {
    const list = wanted === undefined ? [] : Array.isArray(wanted) ? wanted : [wanted];
    const names = allowed.map((v) => `'${v}'`).join(', ');
    if (list.some((v, i) => !METRICS_INCLUDES.includes(v) || !allowed.includes(v) || list.indexOf(v) !== i)) throw new Error(`include takes ${names}, each once.`);
    return list.length ? list.join(',') : undefined;
}

function base64(text: string): string {
    if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
    return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

/** Refuse a destructive call locally unless `confirm: true` (same error as the API's refusal). */
function needConfirm(opts: ConfirmOptions | undefined, what: string): void {
    if (opts?.confirm !== true) {
        throw new HostwolfAppsError(0, `Not done: this would ${what}. Pass { confirm: true } to go ahead.`, { code: 'confirm_required', body: { confirm_required: true, quote: null } });
    }
}

/** `{ data: [...] }` or a bare array → the array. */
function dataOf<T>(r: T[] | { data?: T[] } | null | undefined): T[] {
    return Array.isArray(r) ? r : (r?.data ?? []);
}

/** A restore that has not started yet carries the year-1 time `0001-01-01T00:00:00Z`: no start time to compare. */
function started(restore: { started_at?: string | null }): boolean {
    return !!restore.started_at && !restore.started_at.startsWith('0001-');
}

function newKey(): string {
    return randomUUID();
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,64}$/;

/** An Idempotency-Key of 8-64 letters, digits or dashes. A UUID is generated when none is passed. */
function idempotencyKey(given?: string): string {
    const key = (given ?? newKey()).trim();
    if (!IDEMPOTENCY_KEY.test(key)) throw new Error('Idempotency-Key must be 8-64 letters, digits or dashes.');
    return key;
}

const LABEL_KEY = /^[a-z0-9]([a-z0-9._-]{0,61}[a-z0-9])?$/;
const LABEL_VALUE = /^[A-Za-z0-9._-]{1,63}$/;

function checkLabels(labels: Record<string, string> | undefined, allowEmpty: boolean): void {
    if (!labels) return;
    const entries = Object.entries(labels);
    if (!allowEmpty && entries.length === 0) return;
    if (entries.length > 20) throw new Error('At most 20 labels.');
    for (const [k, v] of entries) {
        if (!LABEL_KEY.test(k) || !LABEL_VALUE.test(v)) throw new Error('A label is key=value: a lowercase key and a value of letters, digits, ".", "_" or "-".');
    }
}

/**
 * Check `X-Hostwolf-Signature` (`t=<unix>,v1=<hex>`). `v1` is HMAC-SHA256 of `${t}.${rawBody}`
 * with the team secret. Returns false when the signature, the timestamp or the tolerance does not match.
 * The compare does not stop at the first differing byte.
 */
export function verifyWebhookSignature(secret: string, header: string, rawBody: string | Uint8Array, toleranceSec = 300): boolean {
    if (!secret || !header) return false;
    let t = '';
    let v1 = '';
    for (const part of header.split(',')) {
        const eq = part.indexOf('=');
        if (eq < 0) continue;
        const name = part.slice(0, eq).trim();
        const value = part.slice(eq + 1).trim();
        if (name === 't' && !t) t = value;
        else if (name === 'v1' && !v1) v1 = value;
    }
    if (!/^\d+$/.test(t) || !/^[0-9a-f]{64}$/i.test(v1)) return false;
    const ts = Number(t);
    if (Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSec) return false;
    const body = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody);
    const mac = createHmac('sha256', secret).update(`${t}.`).update(body).digest();
    const given = Buffer.from(v1, 'hex');
    if (given.length !== mac.length) return false;
    return timingSafeEqual(given, mac);
}

abstract class Resource {
    constructor(protected readonly http: HttpClient) {}
}

// ---- Teams --------------------------------------------------------------------

export class TeamsResource extends Resource {
    /** The team the token belongs to. */
    current(): Promise<Team> {
        return this.http.get('/team');
    }
    /** What the calling token can do: its abilities and whether it is read-only. Works for a token with any ability. */
    token(): Promise<TokenInfo> {
        return this.http.get('/token');
    }
    /** Who the token acts as: the user, the team and the user's role in it, and the token itself (name, abilities, expiry, last use; never the secret). */
    me(): Promise<Me> {
        return this.http.get('/me');
    }
    /** Members of the token's team. */
    members(): Promise<TeamMember[]> {
        return this.http.get('/team/members');
    }
    /** Teams the token can see (its own team). */
    list(): Promise<Team[]> {
        return this.http.get('/teams');
    }
    get(id: number): Promise<Team> {
        return this.http.get(`/teams/${id}`);
    }
    membersOf(id: number): Promise<TeamMember[]> {
        return this.http.get(`/teams/${id}/members`);
    }
    /** Pending invitations of the token's team (owners and admins). */
    invitations(): Promise<TeamInvitation[]> {
        return this.http.get('/team/invitations');
    }
    /**
     * Invite someone by email (owners and admins). The invitation is sent by email; reuse
     * `idempotencyKey` on retries: the same key and body returns the same invitation, the same
     * key with another body is refused with 409.
     */
    invite(input: { email: string; role: TeamRole }, opts: { idempotencyKey?: string } = {}): Promise<TeamInvitation> {
        return this.http.post('/team/invitations', input, { headers: { 'Idempotency-Key': idempotencyKey(opts.idempotencyKey) }, idempotent: true });
    }
    /** Withdraw a pending invitation by its uuid. */
    revokeInvitation(uuid: string): Promise<Message> {
        return this.http.delete(`/team/invitations/${enc(uuid)}`);
    }
    /** Change a member's role Only owners make owners; the last owner cannot be demoted (409). The member's team API tokens are revoked. */
    setMemberRole(userId: number, role: TeamMemberRole): Promise<{ message: string; id: number; role: string }> {
        return this.http.patch(`/team/members/${userId}`, { role }, { idempotent: true });
    }
    /** Remove a member from the team; their team API tokens are revoked. The last owner cannot be removed (409). */
    removeMember(userId: number): Promise<Message> {
        return this.http.delete(`/team/members/${userId}`);
    }
    /** The team's API tokens (name, abilities, last use, expiry; never the secret). Owners and admins see every token of the team, other members only their own. */
    apiTokens(): Promise<TeamApiToken[]> {
        return this.http.get('/team/api-tokens');
    }
    /** Revoke one of your own team tokens (those of the user the calling token belongs to). The calling token must hold every ability of the token it revokes; revoking itself is allowed. */
    revokeApiToken(id: number): Promise<Message> {
        return this.http.delete(`/team/api-tokens/${id}`);
    }
    /** Rename the team or change its description. */
    update(input: { name?: string; description?: string }): Promise<Team> {
        return this.http.patch('/team', input);
    }
    /** One page of the team's audit log (team admins and owners). */
    auditEvents(query: { page?: number; per_page?: number; search?: string; action?: string; source?: string } = {}): Promise<Page<AuditEvent>> {
        return this.http.page('/audit-events', query);
    }
    /** Every audit event, newest first, fetched page by page. */
    allAuditEvents(query: { per_page?: number; search?: string; action?: string; source?: string } = {}): AsyncGenerator<AuditEvent> {
        return this.http.paginate('/audit-events', { per_page: 100, ...query });
    }
    /** Team-wide shared variables (`{{team.KEY}}` in app variables). */
    sharedEnvs(): Promise<SharedEnvironmentVariable[]> {
        return this.http.get('/team/envs');
    }
    createSharedEnv(input: { key: string; value: string; is_shown_once?: boolean }): Promise<SharedEnvironmentVariable> {
        return this.http.post('/team/envs', input);
    }
    updateSharedEnv(id: number, input: { key?: string; value?: string; is_shown_once?: boolean }): Promise<SharedEnvironmentVariable> {
        return this.http.patch(`/team/envs/${id}`, input);
    }
    deleteSharedEnv(id: number): Promise<Message> {
        return this.http.delete(`/team/envs/${id}`);
    }
}

// ---- Projects & environments --------------------------------------------------

export class ProjectsResource extends Resource {
    list(): Promise<Project[]> {
        return this.http.get('/projects');
    }
    /** A project with its environments. */
    get(uuid: string): Promise<Project> {
        return this.http.get(`/projects/${enc(uuid)}`);
    }
    /** Creates a project (with a "production" environment). Returns its uuid. */
    create(input: { name: string; description?: string }): Promise<{ uuid: string }> {
        return this.http.post('/projects', input);
    }
    update(uuid: string, input: { name?: string; description?: string }): Promise<Project> {
        return this.http.patch(`/projects/${enc(uuid)}`, input);
    }
    /** Deletes an empty project (remove its resources first). */
    delete(uuid: string): Promise<Message> {
        return this.http.delete(`/projects/${enc(uuid)}`);
    }

    environments(projectUuid: string): Promise<Environment[]> {
        return this.http.get(`/projects/${enc(projectUuid)}/environments`);
    }
    /** An environment (by name or uuid) with its resources. */
    environment(projectUuid: string, environment: string): Promise<Environment> {
        return this.http.get(`/projects/${enc(projectUuid)}/${enc(environment)}`);
    }
    /** Creates an environment. Only `name` is accepted (the API refuses any other field with 422); `updateEnvironment` can set the description afterwards. */
    createEnvironment(projectUuid: string, input: { name: string }): Promise<{ uuid: string }> {
        return this.http.post(`/projects/${enc(projectUuid)}/environments`, input);
    }
    updateEnvironment(projectUuid: string, environment: string, input: { name?: string; description?: string }): Promise<Environment> {
        return this.http.patch(`/projects/${enc(projectUuid)}/environments/${enc(environment)}`, input);
    }
    /** Deletes an empty environment. */
    deleteEnvironment(projectUuid: string, environment: string): Promise<Message> {
        return this.http.delete(`/projects/${enc(projectUuid)}/environments/${enc(environment)}`);
    }

    /** Project-wide shared variables (`{{project.KEY}}`). */
    sharedEnvs(projectUuid: string): Promise<SharedEnvironmentVariable[]> {
        return this.http.get(`/projects/${enc(projectUuid)}/envs`);
    }
    createSharedEnv(projectUuid: string, input: { key: string; value: string; is_shown_once?: boolean }): Promise<SharedEnvironmentVariable> {
        return this.http.post(`/projects/${enc(projectUuid)}/envs`, input);
    }
    updateSharedEnv(projectUuid: string, id: number, input: { key?: string; value?: string; is_shown_once?: boolean }): Promise<SharedEnvironmentVariable> {
        return this.http.patch(`/projects/${enc(projectUuid)}/envs/${id}`, input);
    }
    deleteSharedEnv(projectUuid: string, id: number): Promise<Message> {
        return this.http.delete(`/projects/${enc(projectUuid)}/envs/${id}`);
    }
    /** Environment-wide shared variables (`{{environment.KEY}}`). */
    environmentSharedEnvs(projectUuid: string, environment: string): Promise<SharedEnvironmentVariable[]> {
        return this.http.get(`/projects/${enc(projectUuid)}/environments/${enc(environment)}/envs`);
    }
    createEnvironmentSharedEnv(projectUuid: string, environment: string, input: { key: string; value: string; is_shown_once?: boolean }): Promise<SharedEnvironmentVariable> {
        return this.http.post(`/projects/${enc(projectUuid)}/environments/${enc(environment)}/envs`, input);
    }
    updateEnvironmentSharedEnv(projectUuid: string, environment: string, id: number, input: { key?: string; value?: string; is_shown_once?: boolean }): Promise<SharedEnvironmentVariable> {
        return this.http.patch(`/projects/${enc(projectUuid)}/environments/${enc(environment)}/envs/${id}`, input);
    }
    deleteEnvironmentSharedEnv(projectUuid: string, environment: string, id: number): Promise<Message> {
        return this.http.delete(`/projects/${enc(projectUuid)}/environments/${enc(environment)}/envs/${id}`);
    }
}

// ---- Applications --------------------------------------------------------------

export interface DeleteApplicationOptions {
    /** Also delete the app's volumes (default true on the API). */
    deleteVolumes?: boolean;
    deleteConfigurations?: boolean;
    dockerCleanup?: boolean;
    deleteConnectedNetworks?: boolean;
}

export class GithubAppsResource extends Resource {
    list(): Promise<GithubAppSummary[]> { return this.http.get('/github-apps'); }
    repositories(id: string): Promise<unknown> { return this.http.get(`/github-apps/${enc(id)}/repositories`); }
    branches(id: string, owner: string, repo: string): Promise<unknown> { return this.http.get(`/github-apps/${enc(id)}/repositories/${enc(owner)}/${enc(repo)}/branches`); }
}
export class ApplicationsResource extends Resource {
    previews(id: string): Promise<PreviewDeployment[]> { return this.http.get(`/applications/${enc(id)}/previews`); }
    createPreview(id: string, input: { pull_request_id: number; [key: string]: unknown }): Promise<unknown> { return this.http.post(`/applications/${enc(id)}/previews`, input); }
    getPreview(id: string, pr: number): Promise<unknown> { return this.http.get(`/applications/${enc(id)}/previews/${pr}`); }
    updatePreview(id: string, pr: number, input: Record<string, unknown>): Promise<unknown> { return this.http.patch(`/applications/${enc(id)}/previews/${pr}`, input); }
    deletePreview(id: string, pr: number): Promise<unknown> { return this.http.delete(`/applications/${enc(id)}/previews/${pr}`); }
    previewLogs(id: string, pr: number): Promise<unknown> { return this.http.get(`/applications/${enc(id)}/previews/${pr}/logs`); }
    tags(id: string): Promise<ApplicationTag[]> { return this.http.get(`/applications/${enc(id)}/tags`); }
    addTags(id: string, input: { tag_name?: string; tag_names?: string[] }): Promise<unknown> { return this.http.post(`/applications/${enc(id)}/tags`, input); }
    removeTag(id: string, tag: string): Promise<unknown> { return this.http.delete(`/applications/${enc(id)}/tags/${enc(tag)}`); }
    clone(id: string, input: { destination_uuid: string; name?: string | null; clone_volumes?: boolean }): Promise<unknown> { return this.http.post(`/applications/${enc(id)}/clone`, input); }
    move(id: string, environmentUuid: string): Promise<unknown> { return this.http.post(`/applications/${enc(id)}/move`, { environment_uuid: environmentUuid }); }
    setSecretManager(id: string, input: { integration_token_uuid: string; settings?: Record<string, unknown> }): Promise<unknown> { return this.http.patch(`/applications/${enc(id)}/secret-manager`, input); }

    /** Every application of the team, optionally filtered by tag name. */
    list(query: { tag?: string } = {}): Promise<Application[]> {
        return this.http.get('/applications', { query });
    }
    get(uuid: string): Promise<Application> {
        return this.http.get(`/applications/${enc(uuid)}`);
    }

    /** Create from a public git repository (any build pack). */
    createFromGit(input: CreateGitApplication): Promise<CreatedApplication> {
        return this.http.post('/applications/public', input);
    }
    /** Create from a private repository using a deploy key stored in the console (Keys & Tokens). */
    createFromPrivateRepo(input: CreatePrivateDeployKeyApplication): Promise<CreatedApplication> {
        return this.http.post('/applications/private-deploy-key', input);
    }
    /** Create from a private repository through a GitHub App connected in the console. */
    createFromGithubApp(input: CreatePrivateGithubAppApplication): Promise<CreatedApplication> {
        return this.http.post('/applications/private-github-app', input);
    }
    /** Create from a Dockerfile you pass as text (no repository needed). */
    createFromDockerfile(input: CreateDockerfileApplication): Promise<CreatedApplication> {
        return this.http.post('/applications/dockerfile', { ...input, dockerfile: base64(input.dockerfile) });
    }
    /** Create from a prebuilt image, e.g. `ghcr.io/acme/web:1.4`. */
    createFromImage(input: CreateDockerImageApplication): Promise<CreatedApplication> {
        return this.http.post('/applications/dockerimage', input);
    }

    /** Change settings (name, domains, ports, build commands, health check, limits…). */
    update(uuid: string, input: Partial<Application> & Record<string, unknown>): Promise<{ uuid: string; [key: string]: unknown }> {
        const body: Record<string, unknown> = { ...input };
        if (typeof body.dockerfile === 'string') body.dockerfile = base64(body.dockerfile);
        return this.http.patch(`/applications/${enc(uuid)}`, body);
    }
    /** Delete the application, its containers and (by default) its volumes. */
    delete(uuid: string, opts: DeleteApplicationOptions = {}): Promise<Message> {
        return this.http.delete(`/applications/${enc(uuid)}`, {
            query: {
                delete_volumes: opts.deleteVolumes,
                delete_configurations: opts.deleteConfigurations,
                docker_cleanup: opts.dockerCleanup,
                delete_connected_networks: opts.deleteConnectedNetworks,
            },
        });
    }

    /** Deploy (build and start). `force` rebuilds without the build cache. */
    deploy(uuid: string, opts: { force?: boolean; instantDeploy?: boolean } = {}): Promise<QueuedDeployment> {
        return this.http.post(`/applications/${enc(uuid)}/start`, undefined, { query: { force: opts.force, instant_deploy: opts.instantDeploy } });
    }
    /** Alias of `deploy`: starting a stopped app runs a deployment. */
    start(uuid: string, opts: { force?: boolean; instantDeploy?: boolean } = {}): Promise<QueuedDeployment> {
        return this.deploy(uuid, opts);
    }
    /** Restart the running containers without rebuilding. */
    restart(uuid: string): Promise<QueuedDeployment> {
        return this.http.post(`/applications/${enc(uuid)}/restart`);
    }
    /** Stop the app (it goes offline until deployed again). */
    stop(uuid: string, opts: { dockerCleanup?: boolean } = {}): Promise<Message> {
        return this.http.post(`/applications/${enc(uuid)}/stop`, undefined, { query: { docker_cleanup: opts.dockerCleanup } });
    }

    /**
     * Recent container logs of the running app. Needs a token with `read:sensitive`.
     * Fails with 400 "Application is not running." when nothing runs.
     */
    async logs(uuid: string, opts: { lines?: number; timestamps?: boolean } = {}): Promise<string> {
        const r = await this.http.get<{ logs: string }>(`/applications/${enc(uuid)}/logs`, { query: { lines: opts.lines, show_timestamps: opts.timestamps } });
        return r?.logs ?? '';
    }

    /** Environment variables. Values are hidden unless the token has `read:sensitive`. */
    envs(uuid: string): Promise<EnvironmentVariable[]> {
        return this.http.get(`/applications/${enc(uuid)}/envs`);
    }
    /** Add one variable. Fails with 409 if the key exists (use `setEnv` to upsert). */
    createEnv(uuid: string, input: EnvVarInput): Promise<{ uuid: string }> {
        return this.http.post(`/applications/${enc(uuid)}/envs`, input);
    }
    /** Change an existing variable's value or flags by key. */
    updateEnv(uuid: string, input: EnvVarInput): Promise<EnvironmentVariable> {
        return this.http.patch(`/applications/${enc(uuid)}/envs`, input);
    }
    /** Patch one variable by UUID or key; omitted flags keep their saved values. */
    patchEnv(uuid: string, variable: string, changes: Partial<EnvVarInput>): Promise<EnvironmentVariable> {
        return this.http.patch(`/applications/${enc(uuid)}/envs/${enc(variable)}`, changes);
    }
    /** Create or update several variables in one call. Restart or redeploy for running containers to see them. */
    setEnvs(uuid: string, vars: EnvVarInput[] | Record<string, string>): Promise<EnvironmentVariable[]> {
        const data = Array.isArray(vars) ? vars : Object.entries(vars).map(([key, value]) => ({ key, value }));
        return this.http.patch(`/applications/${enc(uuid)}/envs/bulk`, { data });
    }
    /** Create or update one variable. */
    async setEnv(uuid: string, input: EnvVarInput): Promise<EnvironmentVariable | undefined> {
        return (await this.setEnvs(uuid, [input]))?.[0];
    }
    deleteEnv(uuid: string, envUuid: string): Promise<Message> {
        return this.http.delete(`/applications/${enc(uuid)}/envs/${enc(envUuid)}`);
    }
    /** Delete a variable by key. Resolves false when there was no such key. */
    async deleteEnvByKey(uuid: string, key: string): Promise<boolean> {
        const hits = (await this.envs(uuid)).filter((e) => e.key === key);
        for (const e of hits) await this.deleteEnv(uuid, e.uuid);
        return hits.length > 0;
    }

    /** Persistent volumes and file mounts of the app. */
    storages(uuid: string): Promise<StorageList> {
        return this.http.get(`/applications/${enc(uuid)}/storages`);
    }
    createStorage(uuid: string, input: CreateStorageInput): Promise<Storage> {
        return this.http.post(`/applications/${enc(uuid)}/storages`, input);
    }
    updateStorage(uuid: string, input: { uuid?: string; id?: number; type: 'persistent' | 'file'; name?: string; mount_path?: string; content?: string; is_preview_suffix_enabled?: boolean }): Promise<Storage> {
        return this.http.patch(`/applications/${enc(uuid)}/storages`, input);
    }
    /** Remove a volume or mount. A volume's files stay on the server until the app is deleted; a file or directory mount's files are deleted at once. */
    deleteStorage(uuid: string, storageUuid: string): Promise<Message> {
        return this.http.delete(`/applications/${enc(uuid)}/storages/${enc(storageUuid)}`);
    }

    /**
     * Create or replace the backup schedule of a volume (`storageUuid` from `storages`).
     * Archives are kept on the server (and in S3 if you set `save_s3`).
     */
    setVolumeBackup(uuid: string, storageUuid: string, schedule: VolumeBackupSchedule): Promise<VolumeBackupScheduleResult> {
        return this.http.put(`/applications/${enc(uuid)}/storages/${enc(storageUuid)}/backups`, schedule, { idempotent: true });
    }
    /** Back up a volume now (it needs a schedule first). */
    runVolumeBackup(uuid: string, storageUuid: string): Promise<Message> {
        return this.http.post(`/applications/${enc(uuid)}/storages/${enc(storageUuid)}/backups/run`);
    }
    /** Remove a volume's backup schedule and delete its archives. */
    deleteVolumeBackup(uuid: string, storageUuid: string): Promise<Message> {
        return this.http.delete(`/applications/${enc(uuid)}/storages/${enc(storageUuid)}/backups`);
    }

    /** The servers the app runs on: the primary (where it is built) and any extra copies. */
    destinations(uuid: string): Promise<ApplicationDestination[]> {
        return this.http.get(`/applications/${enc(uuid)}/destinations`);
    }
    /**
     * Run a copy of the app on another of your app servers too (multi-server).
     * Hostwolf load-balances between the copies; deploy the app afterwards.
     */
    addDestination(uuid: string, destinationUuid: string): Promise<{ message: string; uuid: string }> {
        return this.http.post(`/applications/${enc(uuid)}/destinations`, { destination_uuid: destinationUuid });
    }
    /** Shortcut for `addDestination` with the first destination of `serverUuid`. */
    async addServer(uuid: string, serverUuid: string): Promise<{ message: string; uuid: string }> {
        const [first] = await this.http.get<Destination[]>(`/servers/${enc(serverUuid)}/destinations`);
        if (!first) throw new HostwolfAppsError(404, `Server ${serverUuid} has no destination yet.`, { code: 'not_found' });
        return this.addDestination(uuid, first.uuid);
    }
    /** Stop running the app on an extra server (the primary can't be removed). */
    removeDestination(uuid: string, destinationUuid: string): Promise<Message> {
        return this.http.delete(`/applications/${enc(uuid)}/destinations/${enc(destinationUuid)}`);
    }

    /**
     * Live use of the app, read from its own server when asked (ability `read`).
     * Network and disk totals count since each container started; `writable_layer_bytes` is what
     * the containers wrote to their own layer. 404 when the app is not on a Hostwolf app server;
     * 503 when the numbers cannot be read right now.
     */
    usage(uuid: string): Promise<ApplicationUsage> {
        return this.http.get(`/applications/${enc(uuid)}/usage`);
    }

    /**
     * Logs the app keeps (ability `read:sensitive`). Every app on a Hostwolf app server keeps its
     * logs, for 7 days, at most 100 lines. `search` is at most 200 characters (refused before the
     * request when longer). `since` is an ISO 8601 time; older lines are dropped.
     */
    async archivedLogs(uuid: string, opts: { search?: string; since?: string } = {}): Promise<ApplicationArchivedLogs> {
        if (opts.search !== undefined && opts.search.length > 200) throw new Error('search must be at most 200 characters.');
        const search = opts.search === '' ? undefined : opts.search;
        const since = opts.since === '' ? undefined : opts.since;
        return this.http.get(`/applications/${enc(uuid)}/logs/archive`, { query: { search, since } });
    }

    /**
     * CPU and memory history of the app's primary container (`minutes`: 1-1440, default 10).
     * `include` is one of `'disk'`, `'network'`, `'storage'` or a list of them (each once, any order):
     * `'disk'` adds the server's disk use (percent), its average and the two lines the platform acts on;
     * `'network'` adds `network_rx`/`network_tx` (bytes per second) with their means; `'storage'` adds the
     * writable layer and named volumes of the containers (bytes) with the newest sample of each. A history the
     * metrics agent on the server does not record yet comes back as `null`, one without a sample as `[]`.
     */
    async metrics(uuid: string, opts: { minutes?: number; include?: MetricsInclude | MetricsInclude[] } = {}): Promise<ApplicationMetrics> {
        return this.http.get(`/applications/${enc(uuid)}/metrics`, { query: { minutes: opts.minutes, include: includeQuery(opts.include, METRICS_INCLUDES) } });
    }

    /** Images available to roll back to. */
    rollbackImages(uuid: string): Promise<unknown> {
        return this.http.get(`/applications/${enc(uuid)}/rollback-images`);
    }
    /** Redeploy an earlier image tag (from `rollbackImages`). */
    rollback(uuid: string, tag: string): Promise<QueuedDeployment> {
        return this.http.post(`/applications/${enc(uuid)}/rollback`, { tag });
    }
}

// ---- Autoscaling -----------------------------------------------------------------

export class AutoscalingResource extends Resource {
    /** Scoped to this app or worker; expires after five minutes. Limits and caps still apply. */
    signal(applicationUuid: string, signal: ScalingSignal): Promise<{ accepted: boolean; expires_in: number }> {
        const want = signal.want !== undefined, copies = signal.copies !== undefined;
        if (want === copies || (want && !['more', 'less', 'hold'].includes(signal.want!)) || (copies && (!Number.isInteger(signal.copies) || signal.copies! < 1))) {
            throw new Error('Pass exactly one of want (more, less, hold) or a positive integer copies.');
        }
        return this.http.post(`/applications/${enc(applicationUuid)}/autoscaling/signal`, signal);
    }
    /**
     * The app's policy, whether it can be turned on (`blocker`), and live copies/CPU/spend.
     * `status.scale_blocked` is set while a sold-out region stops scaling: `region_fallback` is
     * off, no other region may be used, or (`region_fallback_scope` `continent`) no region on the
     * same continent has room.
     */
    get(applicationUuid: string): Promise<Autoscaling> {
        return this.http.get(`/applications/${enc(applicationUuid)}/autoscaling`);
    }
    /**
     * Change the policy; fields you leave out keep their value. Turning it on
     * needs an active server subscription: autoscaled hours are billed at the
     * regular hourly price, up to `monthly_cap_usd`.
     */
    update(applicationUuid: string, policy: Partial<AutoscalingPolicy>): Promise<{ message: string; policy: AutoscalingPolicy }> {
        return this.http.put(`/applications/${enc(applicationUuid)}/autoscaling`, policy, { idempotent: true });
    }
    enable(applicationUuid: string, policy: Partial<Omit<AutoscalingPolicy, 'enabled'>> = {}) {
        return this.update(applicationUuid, { ...policy, enabled: true });
    }
    disable(applicationUuid: string) {
        return this.update(applicationUuid, { enabled: false });
    }
}

// ---- Workers and scheduled jobs ----------------------------------------------------

/**
 * Workers of a web app: its code and variables with their own command and no web address. A new
 * or changed worker runs after its next deploy; workers are rebuilt after each deploy of the web app.
 */
export class WorkersResource extends Resource {
    /** The workers, the release command and the web start command. */
    async list(applicationUuid: string): Promise<WorkerList> {
        const body = await this.http.get<any>(`/applications/${enc(applicationUuid)}/workers`);
        return { data: dataOf<Worker>(body), release_command: body?.release_command ?? null, start_command: body?.start_command ?? null };
    }
    get(applicationUuid: string, workerUuid: string): Promise<Worker> {
        return this.http.get(`/applications/${enc(applicationUuid)}/workers/${enc(workerUuid)}`);
    }
    /** Add a worker (at most 10). It is not deployed yet: call `deploy` next. */
    create(applicationUuid: string, input: WorkerCreateInput): Promise<Worker> {
        return this.http.post(`/applications/${enc(applicationUuid)}/workers`, input);
    }
    /** Change the command, copies (`replicas`) or name; applies on the worker's next deploy. */
    update(applicationUuid: string, workerUuid: string, changes: { command?: string; replicas?: number; name?: string }): Promise<Worker> {
        return this.http.patch(`/applications/${enc(applicationUuid)}/workers/${enc(workerUuid)}`, changes, { idempotent: true });
    }
    /** Stop and delete a worker and its scheduled jobs. Needs `{ confirm: true }`; without it nothing is sent. */
    delete(applicationUuid: string, workerUuid: string, opts: ConfirmOptions = {}): Promise<{ message: string }> {
        needConfirm(opts, `stop and delete the worker ${workerUuid} and its scheduled jobs`);
        return this.http.delete(`/applications/${enc(applicationUuid)}/workers/${enc(workerUuid)}`, { body: { confirm: true }, idempotent: true });
    }
    /** Deploy only this worker. Follow it with `deployments.wait(deployment_uuid)`. */
    deploy(applicationUuid: string, workerUuid: string): Promise<{ message: string; deployment_uuid: string | null }> {
        return this.http.post(`/applications/${enc(applicationUuid)}/workers/${enc(workerUuid)}/deploy`);
    }
    /**
     * Set the release command: it runs once per deploy in a new container with the new code, before
     * the new version starts; if it fails, the deploy stops. `null` removes it.
     */
    setReleaseCommand(applicationUuid: string, command: string | null): Promise<{ message: string; release_command: string | null }> {
        return this.http.put(`/applications/${enc(applicationUuid)}/release-command`, { command }, { idempotent: true });
    }
}

/**
 * Scheduled jobs (cron) of an app. A job runs inside the app's running container; for a worker's
 * jobs pass the worker's uuid as `applicationUuid`.
 */
export class JobsResource extends Resource {
    list(applicationUuid: string): Promise<ScheduledJob[]> {
        return this.http.get(`/applications/${enc(applicationUuid)}/scheduled-tasks`);
    }
    create(applicationUuid: string, input: ScheduledJobInput): Promise<ScheduledJob> {
        return this.http.post(`/applications/${enc(applicationUuid)}/scheduled-tasks`, input);
    }
    update(applicationUuid: string, jobUuid: string, changes: Partial<ScheduledJobInput>): Promise<ScheduledJob> {
        return this.http.patch(`/applications/${enc(applicationUuid)}/scheduled-tasks/${enc(jobUuid)}`, changes, { idempotent: true });
    }
    /** Delete a job. Needs `{ confirm: true }`; without it nothing is sent. */
    delete(applicationUuid: string, jobUuid: string, opts: ConfirmOptions = {}): Promise<{ message: string }> {
        needConfirm(opts, `delete the scheduled job ${jobUuid}`);
        return this.http.delete(`/applications/${enc(applicationUuid)}/scheduled-tasks/${enc(jobUuid)}`, { idempotent: true });
    }
    /** Run a job now. Its run shows in `executions` with `execution_uuid` once it starts. */
    run(applicationUuid: string, jobUuid: string): Promise<{ message: string; execution_uuid: string }> {
        return this.http.post(`/applications/${enc(applicationUuid)}/scheduled-tasks/${enc(jobUuid)}/execute`);
    }
    /** The job's runs, newest first, with status, duration and output (`message`). */
    executions(applicationUuid: string, jobUuid: string): Promise<ScheduledJobExecution[]> {
        return this.http.get(`/applications/${enc(applicationUuid)}/scheduled-tasks/${enc(jobUuid)}/executions`);
    }
    /**
     * Run a job now and wait until that run finishes (default timeout 15 minutes). Returns the run;
     * check `status` (`success` or `failed`).
     */
    async runAndWait(applicationUuid: string, jobUuid: string, opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {}): Promise<ScheduledJobExecution> {
        const { execution_uuid: id } = await this.run(applicationUuid, jobUuid);
        if (!id) throw new HostwolfAppsError(0, 'The API did not return the run id.', { code: 'no_execution_uuid' });
        const deadline = Date.now() + (opts.timeoutMs ?? 15 * 60_000);
        for (;;) {
            if (opts.signal?.aborted) throw new HostwolfAppsError(0, 'Wait aborted', { code: 'aborted' });
            const run = (await this.executions(applicationUuid, jobUuid)).find((x) => x.uuid === id);
            if (run && run.status !== 'running') return run;
            const interval = opts.intervalMs ?? 2_000;
            if (Date.now() + interval > deadline) throw new HostwolfAppsError(0, `Run ${id} has not finished yet.`, { code: 'timeout', body: run ?? null });
            await new Promise((r) => setTimeout(r, interval));
        }
    }
}

// ---- Custom domains ------------------------------------------------------------------

function pageQuery(opts: PageOptions): Record<string, number> | undefined {
    const q: Record<string, number> = {};
    if (opts.perPage !== undefined) q.per_page = checkPageNumber('perPage', opts.perPage, 200);
    if (opts.page !== undefined) q.page = checkPageNumber('page', opts.page);
    return Object.keys(q).length ? q : undefined;
}

function checkPageNumber(name: string, n: number, max = Infinity): number {
    if (!Number.isInteger(n) || n < 1 || n > max) throw new RangeError(`${name} must be a whole number from 1${max === Infinity ? '' : ` to ${max}`}.`);
    return n;
}

/** Fetch pages until one comes back short (these lists answer a plain array). */
async function pageThrough<T>(fetchPage: (page: number) => Promise<T[]>, perPage: number): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; ; page++) {
        const rows = await fetchPage(page);
        out.push(...rows);
        if (rows.length < perPage) return out;
    }
}

/**
 * The TXT record to publish, from the 409 `add` answers when another team holds the name unverified.
 * Returns null for any other error.
 */
export function verificationRecord(err: unknown): CustomDomainVerificationRecord | null {
    const rec = (err as any)?.body?.verification_record;
    return err instanceof HostwolfAppsError && err.status === 409 && rec && typeof rec.name === 'string' && typeof rec.value === 'string' ? rec : null;
}

/** The TXT record a domain still needs, or null when it is verified (or served by an older API). */
export function pendingVerification(domain: CustomDomain): CustomDomainVerificationRecord | null {
    if (domain.verified === true) return null;
    return domain.verification_record ?? null;
}

/** "https://WWW.shop.com/" → "www.shop.com". */
function domainHost(domain: string): string {
    return domain.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/[/?#].*$/, '').replace(/\.$/, '').toLowerCase();
}

/**
 * Custom domains of an app. By default a domain goes through the Hostwolf edge: one CNAME record
 * to edge.app.hostwolf.net, an automatic TLS certificate, caching of static files that follows your
 * Cache-Control headers, DDoS protection and nearest-city routing. With `edge: false` it is served
 * directly from the server (A/AAAA records).
 */
export class CustomDomainsResource extends Resource {
    private path(applicationUuid: string, domain?: string): string {
        const base = `/applications/${enc(applicationUuid)}/custom-domains`;
        return domain === undefined ? base : `${base}/${enc(domainHost(domain))}`;
    }
    /** Up to 200 domains; `perPage`/`page` page through more. */
    list(applicationUuid: string, opts: PageOptions = {}): Promise<CustomDomain[]> {
        return this.http.get<any>(this.path(applicationUuid), { query: pageQuery(opts) }).then((r) => dataOf<CustomDomain>(r));
    }
    /** Every domain of the app, page by page. */
    all(applicationUuid: string, perPage = 100): Promise<CustomDomain[]> {
        return pageThrough((page) => this.list(applicationUuid, { perPage, page }), perPage);
    }
    /**
     * Add a domain to the app. The answer lists the DNS records to add (`dns_records`). A new domain is
     * `pending_verification` until the TXT record in `verification_record` is published. When another
     * team holds the name unverified, the call fails with HTTP 409 and `verificationRecord(err)` gives
     * the TXT to publish; add it, then call `add` again.
     */
    add(applicationUuid: string, input: AddCustomDomainInput): Promise<CustomDomain> {
        return this.http.post(this.path(applicationUuid), { domain: domainHost(input.domain), edge: input.edge ?? true });
    }
    /** One domain; `refresh: true` checks the verification TXT, DNS and the certificate again now. */
    get(applicationUuid: string, domain: string, opts: { refresh?: boolean } = {}): Promise<CustomDomain> {
        return this.http.get(this.path(applicationUuid, domain), opts.refresh ? { query: { refresh: 1 } } : undefined);
    }
    /** Turn the Hostwolf edge on or off; the answer has the new DNS records. */
    setEdge(applicationUuid: string, domain: string, edge: boolean): Promise<CustomDomain> {
        return this.http.patch(this.path(applicationUuid, domain), { edge }, { idempotent: true });
    }
    /** Remove the domain from the app and from the edge. */
    remove(applicationUuid: string, domain: string): Promise<{ deleted: boolean }> {
        return this.http.delete(this.path(applicationUuid, domain), { idempotent: true });
    }
    /**
     * Purge the edge cache of a domain. Allowed once a minute per domain (HTTP 429 otherwise);
     * HTTP 409 when the domain does not use the edge.
     */
    purgeCache(applicationUuid: string, domain: string): Promise<{ purged: boolean }> {
        return this.http.post(`${this.path(applicationUuid, domain)}/purge-cache`);
    }
}

// ---- Deployments -----------------------------------------------------------------

export interface WaitForDeploymentOptions {
    /** Give up after this long (default 15 minutes). Throws a `timeout` error. */
    timeoutMs?: number;
    /** Poll interval (default 3 s). */
    intervalMs?: number;
    /** Called whenever the status changes. */
    onStatus?: (status: string, deployment: Deployment) => void;
    /** Throw if the deployment fails or is cancelled (default true). */
    throwOnFailure?: boolean;
    signal?: AbortSignal;
}

const DONE = new Set(['finished', 'failed', 'cancelled-by-user', 'cancelled']);

/** Turn a deployment's `logs` JSON into lines (hidden build-system lines are left out unless `includeHidden`). */
export function parseDeploymentLogs(deployment: Pick<Deployment, 'logs'> | null | undefined, opts: { includeHidden?: boolean } = {}): DeploymentLogLine[] {
    const raw = deployment?.logs;
    if (!raw) return [];
    let entries: any;
    try {
        entries = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        return String(raw)
            .split('\n')
            .map((output) => ({ output }));
    }
    if (!Array.isArray(entries)) return [];
    return entries.filter((e) => opts.includeHidden || !e?.hidden).map((e) => ({ ...e, output: String(e?.output ?? '') }));
}

export class DeploymentsResource extends Resource {
    /** Deployments queued or running right now, across the team. */
    running(): Promise<Deployment[]> {
        return this.http.get('/deployments');
    }
    /** One deployment, with its `logs` (see `parseDeploymentLogs`). */
    get(deploymentUuid: string): Promise<Deployment> {
        return this.http.get(`/deployments/${enc(deploymentUuid)}`);
    }
    cancel(deploymentUuid: string): Promise<Message> {
        return this.http.post(`/deployments/${enc(deploymentUuid)}/cancel`);
    }
    /** One page of an application's deployments, newest first. */
    async forApplication(applicationUuid: string, opts: { skip?: number; take?: number } = {}): Promise<{ count: number; deployments: Deployment[] }> {
        const r: any = await this.http.get(`/deployments/applications/${enc(applicationUuid)}`, { query: { skip: opts.skip ?? 0, take: opts.take ?? 10 } });
        return { count: Number(r?.count ?? r?.deployments?.length ?? 0), deployments: r?.deployments ?? [] };
    }
    /** Every deployment of an application, newest first, fetched page by page. */
    allForApplication(applicationUuid: string, opts: { pageSize?: number } = {}): AsyncGenerator<Deployment> {
        return paginateOffset(async (skip, take) => {
            const r = await this.forApplication(applicationUuid, { skip, take });
            return { items: r.deployments, total: r.count };
        }, opts.pageSize ?? 20);
    }
    /**
     * Deploy apps by uuid(s) or tag name(s) (comma-separated). Returns one entry
     * per app with its `deployment_uuid`.
     */
    async deploy(opts: { uuid?: string | string[]; tag?: string | string[]; force?: boolean; pullRequestId?: number; dockerTag?: string }): Promise<DeployResult[]> {
        const list = (v?: string | string[]) => (Array.isArray(v) ? v.join(',') : v);
        const r: any = await this.http.post('/deploy', undefined, {
            query: { uuid: list(opts.uuid), tag: list(opts.tag), force: opts.force, pull_request_id: opts.pullRequestId, docker_tag: opts.dockerTag },
        });
        // A deploy by tag answers `{message, details}`; by uuid `{deployments}`.
        return r?.deployments ?? r?.details ?? [];
    }

    /**
     * Poll a deployment until it finishes. Resolves with the final deployment;
     * by default throws a `HostwolfAppsError` (code `deployment_failed` /
     * `deployment_cancelled`) if it didn't succeed, with the last log lines in
     * the message.
     */
    async wait(deploymentUuid: string, opts: WaitForDeploymentOptions = {}): Promise<Deployment> {
        const deadline = Date.now() + (opts.timeoutMs ?? 15 * 60_000);
        const interval = opts.intervalMs ?? 3000;
        let last = '';
        for (;;) {
            if (opts.signal?.aborted) throw new HostwolfAppsError(0, 'Wait aborted', { code: 'aborted' });
            let d: Deployment | null = null;
            try {
                d = await patient(() => this.get(deploymentUuid));
            } catch (err) {
                // A deployment row can take a moment to appear right after queueing.
                if (!(err instanceof HostwolfAppsError && err.status === 404 && last === '')) throw err;
            }
            if (d) {
                if (d.status !== last) {
                    last = d.status;
                    opts.onStatus?.(d.status, d);
                }
                if (DONE.has(d.status)) {
                    if (d.status !== 'finished' && opts.throwOnFailure !== false) {
                        const tail = parseDeploymentLogs(d)
                            .slice(-15)
                            .map((l) => l.output)
                            .join('\n');
                        throw new HostwolfAppsError(0, `Deployment ${deploymentUuid} ${d.status === 'failed' ? 'failed' : 'was cancelled'}.${tail ? `\n${tail}` : ''}`, {
                            code: d.status === 'failed' ? 'deployment_failed' : 'deployment_cancelled',
                            body: d,
                        });
                    }
                    return d;
                }
            }
            if (Date.now() + interval > deadline) {
                throw new HostwolfAppsError(0, `Deployment ${deploymentUuid} is still ${last || 'queued'} after ${Math.round((opts.timeoutMs ?? 900_000) / 1000)}s.`, { code: 'timeout', body: d });
            }
            await new Promise((r) => setTimeout(r, interval));
        }
    }
}

// ---- Servers (read) -------------------------------------------------------------------

export class ServerFirewallResource extends Resource {
    /** The firewall and whether it is applied. `rules` is null when inbound is allowed. */
    get(uuid: string): Promise<FirewallState> {
        return this.http.get(`/hostwolf/servers/${enc(uuid)}/firewall`);
    }
    /** Replace the firewall. Inbound defaults to deny. Empty outbound allows outbound except TCP port 25. */
    set(uuid: string, rules: Firewall): Promise<FirewallState> {
        if (!rules || typeof rules !== 'object' || Array.isArray(rules) || (!('inbound' in rules) && !('outbound' in rules))) throw new Error('Pass inbound and/or outbound rules; use clear to remove the firewall');
        return this.http.put(`/hostwolf/servers/${enc(uuid)}/firewall`, rules, { idempotent: true });
    }
    /** Remove the firewall. Inbound is allowed again. TCP port 25 outbound stays blocked. */
    clear(uuid: string): Promise<FirewallState> {
        return this.http.delete(`/hostwolf/servers/${enc(uuid)}/firewall`);
    }
}

export class ServerLogDrainsResource extends Resource {
    /** Where the app server forwards its container logs (New Relic, Axiom or a custom Fluent Bit output) and whether it is on. Keys need `read:sensitive`. */
    get(uuid: string): Promise<LogDrainSettings> {
        return this.http.get(`/servers/${enc(uuid)}/log-drains`);
    }
    /** Change the destination. Send only what changes; turn the current destination off (`is_logdrain_*_enabled: false`) before another one on; off stops the forwarding. */
    set(uuid: string, settings: LogDrainInput): Promise<LogDrainSettings> {
        if (!settings || typeof settings !== 'object' || Array.isArray(settings) || Object.keys(settings).length === 0) throw new Error('Pass the log drain fields to change');
        return this.http.patch(`/servers/${enc(uuid)}/log-drains`, settings);
    }
}

export class ServersResource extends Resource {
    readonly firewall: ServerFirewallResource;
    readonly logDrains: ServerLogDrainsResource;
    readonly protection = { set: (uuid: string, value: boolean): Promise<PurchasedServer> => this.setProtection(uuid, value) };
    setProtection(uuid: string, value: boolean): Promise<PurchasedServer> { return this.http.put(`/hostwolf/servers/${enc(uuid)}/protection`, { protected: value }, { idempotent: true }); }
    constructor(http: HttpClient) {
        super(http);
        this.firewall = new ServerFirewallResource(http);
        this.logDrains = new ServerLogDrainsResource(http);
    }

    /** Graceful server power. Reuse idempotencyKey on retries; stopped servers keep billing. */
    power(uuid: string, action: 'restart' | 'stop' | 'start', opts: { confirm?: boolean; idempotencyKey?: string } = {}): Promise<ServerPowerOperation | ServerPowerConfirmation> {
        if (opts.confirm && !opts.idempotencyKey) throw new Error('idempotencyKey is required to confirm a server power operation');
        return this.http.post(`/servers/${enc(uuid)}/${action}`, { confirm: opts.confirm ?? false },
            { headers: opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : undefined, idempotent: !!opts.idempotencyKey });
    }
    restart(uuid: string, opts: { confirm?: boolean; idempotencyKey?: string } = {}) { return this.power(uuid, 'restart', opts); }
    stop(uuid: string, opts: { confirm?: boolean; idempotencyKey?: string } = {}) { return this.power(uuid, 'stop', opts); }
    start(uuid: string, opts: { confirm?: boolean; idempotencyKey?: string } = {}) { return this.power(uuid, 'start', opts); }

    /** The last quote shown for a (server, size, modes): its price and hardware travel with the confirmation (A24 M11). */
    private readonly resizeQuotes = new Map<string, { price: number; offer?: string; at: number }>();

    /**
     * Quote a size change, then confirm using one stable key on retries. A confirmation always carries the price (`expected_monthly_price`)
     * and hardware (`expected_offer_id`) of the quote the caller saw: the one this client returned for the same server, size and modes, or
     * (when none was asked for first) a fresh quote taken just before. Pass `expectedMonthlyPrice` / `expectedOfferId` to pin your own.
     */
    resize(uuid: string, size: ServerSize, opts: { confirm?: boolean; idempotencyKey?: string; expectedOfferId?: string; resizeMode?: 'auto' | 'replace' | 'in_place'; acknowledgeRestart?: boolean; expectedMonthlyPrice?: number; maxPriceMonthly?: number; executionMode?: 'live' | 'paused' } = {}): Promise<ServerResizeQuote | ServerResizeOperation> {
        if (opts.confirm && !opts.idempotencyKey) throw new Error('idempotencyKey is required to confirm a server resize');
        return this.resizeCall(uuid, size, opts);
    }

    private async resizeCall(uuid: string, size: ServerSize, opts: { confirm?: boolean; idempotencyKey?: string; expectedOfferId?: string; resizeMode?: 'auto' | 'replace' | 'in_place'; acknowledgeRestart?: boolean; expectedMonthlyPrice?: number; maxPriceMonthly?: number; executionMode?: 'live' | 'paused' }): Promise<ServerResizeQuote | ServerResizeOperation> {
        const path = `/servers/${enc(uuid)}/resize`;
        const base = { size, ...(opts.resizeMode !== undefined ? { resize_mode: opts.resizeMode } : {}), ...(opts.executionMode !== undefined ? { execution_mode: opts.executionMode } : {}) };
        const memo = `${uuid}|${size}|${opts.resizeMode ?? ''}|${opts.executionMode ?? ''}`;
        const remember = (q: any) => {
            if (q && typeof q.monthly_price_new === 'number') this.resizeQuotes.set(memo, { price: q.monthly_price_new, offer: typeof q.hardware?.offer_id === 'string' ? q.hardware.offer_id : undefined, at: Date.now() });
        };
        if (!opts.confirm) {
            const quote = await this.http.post<ServerResizeQuote>(path, base);
            remember(quote);
            return quote;
        }
        let price = opts.expectedMonthlyPrice;
        let offer = opts.expectedOfferId;
        if (price === undefined) {
            let known = this.resizeQuotes.get(memo);
            if (!known || Date.now() - known.at > 30 * 60_000) {
                remember(await this.http.post<ServerResizeQuote>(path, base));
                known = this.resizeQuotes.get(memo);
            }
            if (known) { price = known.price; offer = offer ?? known.offer; }
        }
        return this.http.post(path, { ...base, confirm: true, ...(offer ? { expected_offer_id: offer } : {}), ...(opts.acknowledgeRestart !== undefined ? { acknowledge_restart: opts.acknowledgeRestart } : {}), ...(price !== undefined ? { expected_monthly_price: price } : {}), ...(opts.maxPriceMonthly !== undefined ? { max_price_monthly: opts.maxPriceMonthly } : {}) },
            { headers: opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : undefined, idempotent: !!opts.idempotencyKey });
    }

    /** App servers attached to the team. Use `uuid` as `server_uuid` when creating apps. */
    list(): Promise<Server[]> {
        return this.http.get('/servers');
    }
    get(uuid: string): Promise<Server> {
        return this.http.get(`/servers/${enc(uuid)}`);
    }
    /** Applications and services running on a server. */
    resources(uuid: string): Promise<ServerResource[]> {
        return this.http.get(`/servers/${enc(uuid)}/resources`);
    }
    domains(uuid: string): Promise<ServerDomains[]> {
        return this.http.get(`/servers/${enc(uuid)}/domains`);
    }
    /** Docker networks on a server; pass one's uuid to `applications.addDestination`. */
    destinations(uuid: string): Promise<Destination[]> {
        return this.http.get(`/servers/${enc(uuid)}/destinations`);
    }
    /**
     * CPU and memory history of a server (`minutes`: 1-1440).
     * `include: 'disk'` also returns disk use (percent), its average, the percent an alert opens
     * above and the percent above which a new deploy is refused. Network and storage are histories
     * of an application (`applications.metrics`).
     */
    async metrics(uuid: string, opts: { minutes?: number; include?: 'disk' } = {}): Promise<ServerMetrics> {
        return this.http.get(`/servers/${enc(uuid)}/metrics`, { query: { minutes: opts.minutes, include: includeQuery(opts.include, ['disk']) } });
    }

    /**
     * Delete a purchased server (app server or VPS) for good: by its purchased `uuid` or its app
     * server uuid (`server_uuid`). Needs `{ confirm: true }`; without it nothing is sent.
     * A server that still runs managed databases is refused (409, code `databases_on_server`)
     * unless `deleteDatabases: true`. A VPS with snapshots needs `snapshots: 'keep'` (kept and still
     * billed) or `'delete'`; without it the API answers 422 code `snapshots_choice_required`.
     * An app server or VPS that is being resized is deleted like any other: the resize is cancelled first
     * and the new size is never billed. A database server that is resizing answers 409 `resizing` until
     * its resize is 45 minutes old.
     * Safe to retry: deleting twice returns the same server.
     */
    delete(uuid: string, opts: { confirm: true; deleteDatabases?: boolean; snapshots?: 'keep' | 'delete'; atPeriodEnd?: boolean }): Promise<ServerDeleteResult> {
        if (opts?.confirm !== true) throw new Error('confirm: true is required to delete a server; deleting is permanent');
        if (opts.snapshots !== undefined && opts.snapshots !== 'keep' && opts.snapshots !== 'delete') throw new Error("snapshots must be 'keep' or 'delete'");
        return this.http.delete(`/servers/${enc(uuid)}`, {
            body: {
                confirm: true,
                ...(opts.deleteDatabases ? { delete_databases: true } : {}),
                ...(opts.snapshots ? { snapshots: opts.snapshots } : {}),
                ...(opts.atPeriodEnd ? { at_period_end: true } : {}),
            },
            idempotent: true,
        });
    }

    /**
     * Change the name, description or deployment limits of an app server.
     * `uuid` is the app server uuid (`server_uuid` on a purchased server).
     */
    async update(uuid: string, input: ServerSettingsInput): Promise<Server> {
        const body: Record<string, unknown> = {};
        if (input.name !== undefined) body.name = input.name;
        if (input.description !== undefined) body.description = input.description;
        if (input.dynamic_timeout !== undefined) body.dynamic_timeout = input.dynamic_timeout;
        if (input.concurrent_builds !== undefined) body.concurrent_builds = input.concurrent_builds;
        if (input.deployment_queue_limit !== undefined) body.deployment_queue_limit = input.deployment_queue_limit;
        if (Object.keys(body).length === 0) throw new Error('Pass a name, a description or a deployment limit.');
        return this.http.patch(`/servers/${enc(uuid)}`, body);
    }

    /**
     * Order one or more VPS, billed per started hour, from creation until deletion. An Idempotency-Key is generated
     * when you leave it out; reuse the same key on retries. Returns the servers from the 202 body.
     * A team that pays from credit needs a full month of the price in it: the VPS is created at once, or, with less, the call throws 402
     * `insufficient_credit` and nothing is ordered. A team without a credit account (or with a suspended one) gets, where card payments are
     * available, an order that is WAITING FOR PAYMENT: the returned server has `status: 'pending'` and `checkout_url`, and nothing is created until that page is paid
     * (one VPS per call; an unpaid order expires after 24 hours). Always check `checkout_url`.
     * Throws before the request when `os` and `snapshot_id` are both set or both missing.
     */
    async create(input: CreateVpsInput, opts: { idempotencyKey?: string } = {}): Promise<PurchasedServer[]> {
        const { servers, checkout_url } = await this.order({ kind: 'vps', ...input }, opts);
        return checkout_url ? servers.map((s) => ({ ...s, checkout_url })) : servers;
    }

    /**
     * Order an app server, database server, storage server or VPS.
     * App, database and storage orders return `checkout_url` when account credit does not cover the first month.
     * A VPS is billed per started hour, from creation until deletion. A team that pays from credit pays for it from there (`checkout_url` null; too
     * little credit is 402 `insufficient_credit`); a team without a credit account, or with a suspended one, gets `checkout_url`, and the VPS is
     * waiting for payment until that page is paid.
     * An Idempotency-Key is generated when you leave it out; reuse the same key on retries.
     */
    async order(input: CreateServerInput, opts: { idempotencyKey?: string } = {}): Promise<ServerOrder> {
        const kind = input.kind;
        if (kind !== 'app' && kind !== 'vps' && kind !== 'database') throw new Error('kind must be app, vps or database.');
        if (!input.size?.trim() || !input.region?.trim()) throw new Error('Pass size and region.');
        const body: Record<string, unknown> = { kind, size: input.size.trim(), region: input.region.trim() };
        if (kind === 'vps') {
            const os = input.os?.trim() || undefined;
            const snapshot = input.snapshot_id?.trim() || undefined;
            if (Boolean(os) === Boolean(snapshot)) throw new Error('Pass os or snapshot_id, and not both.');
            const keys = (input.ssh_public_keys ?? []).map((k) => k.trim()).filter(Boolean);
            const keyIds = input.ssh_key_ids ?? [];
            if (keyIds.some((id) => !Number.isInteger(id) || id < 1)) throw new Error('ssh_key_ids must be ids of the team\'s SSH keys (sshKeys.list).');
            if (keys.length + keyIds.length < 1 || keys.length + keyIds.length > 20) throw new Error('Pass 1 to 20 SSH keys in all: public keys (ssh_public_keys) and ids of saved keys (ssh_key_ids).');
            if (input.count !== undefined && (!Number.isInteger(input.count) || input.count < 1 || input.count > 20)) throw new Error('count must be from 1 to 20.');
            if (input.boot && input.boot !== 'standard' && input.boot !== 'minimal') throw new Error('boot must be standard or minimal.');
            if (input.agent && input.agent !== 'full' && input.agent !== 'minimal') throw new Error('agent must be full or minimal.');
            if (input.placement_group && !['any', '1', '2'].includes(input.placement_group)) throw new Error('placement_group must be any, 1 or 2.');
            if (input.user_data !== undefined && new TextEncoder().encode(input.user_data).length > 16 * 1024) throw new Error('user_data must be at most 16 KiB.');
            checkLabels(input.labels, true);
            if (keys.length) body.ssh_public_keys = keys;
            if (keyIds.length) body.ssh_key_ids = keyIds;
            if (os) body.os = os;
            if (snapshot) body.snapshot_id = snapshot;
            if (input.user_data !== undefined) body.user_data = input.user_data;
            if (input.labels) body.labels = input.labels;
            if (input.count !== undefined) body.count = input.count;
            if (input.boot) body.boot = input.boot;
            if (input.agent) body.agent = input.agent;
            if (input.placement_group) body.placement_group = input.placement_group;
            if (input.firewall !== undefined) body.firewall = input.firewall;
        } else if (input.purpose !== undefined || input.volume_gb !== undefined) {
            if (input.purpose !== 'storage') throw new Error("purpose must be storage.");
            if (kind !== 'database') throw new Error('purpose storage is only for a database server.');
            if (!Number.isInteger(input.volume_gb) || (input.volume_gb ?? 0) < 1) throw new Error('Pass volume_gb (a whole number of GB) for a storage server.');
            body.purpose = 'storage';
            body.volume_gb = input.volume_gb;
        }
        if (input.expected_offer_id) body.expected_offer_id = input.expected_offer_id;
        if (input.max_price_monthly !== undefined) body.max_price_monthly = input.max_price_monthly;
        const key = idempotencyKey(opts.idempotencyKey);
        const r = await this.http.post<{ servers?: PurchasedServer[]; checkout_url?: string | null }>('/hostwolf/servers', body, { headers: { 'Idempotency-Key': key }, idempotent: true });
        return { servers: r?.servers ?? [], checkout_url: r?.checkout_url ?? null };
    }

    /** Resume an unpaid order. When account credit covers it, the server starts and `checkout_url` is null. */
    checkout(uuid: string): Promise<ServerCheckout> {
        return this.http.post(`/hostwolf/servers/${enc(uuid)}/checkout`);
    }
    /** Replace the labels on a purchased server. Pass `{}` to clear them. */
    setLabels(uuid: string, labels: Record<string, string>): Promise<PurchasedServer> {
        checkLabels(labels, true);
        return this.http.patch(`/hostwolf/servers/${enc(uuid)}/labels`, { labels }, { idempotent: true });
    }
    /** Servers the team bought (app servers and VPS) with size, city, status and price. Buying and deleting happen in the console or with `delete`. `label` keeps servers that have every `key=value`. */
    purchased(opts: { label?: string | string[] } & PageOptions = {}): Promise<PurchasedServer[]> {
        const label = opts.label === undefined ? undefined : (Array.isArray(opts.label) ? opts.label : [opts.label]).filter((x) => x !== '');
        const query = { ...pageQuery(opts), ...(label?.length ? { label } : {}) };
        return this.http.get('/hostwolf/servers', { query: Object.keys(query).length ? query : undefined });
    }
    /** Every purchased server, page by page (one call returns at most 200). */
    purchasedAll(opts: { label?: string | string[]; perPage?: number } = {}): Promise<PurchasedServer[]> {
        const perPage = opts.perPage ?? 100;
        return pageThrough((page) => this.purchased({ label: opts.label, perPage, page }), perPage);
    }
    /** One purchased server by its uuid. */
    purchasedServer(uuid: string): Promise<PurchasedServer> {
        return this.http.get(`/hostwolf/servers/${enc(uuid)}`);
    }
    /**
     * Outbound traffic of a purchased server in a month (UTC, default this month) and what it
     * costs so far: 1 TB a month is included, then each whole GB costs `price_per_gb`.
     */
    traffic(uuid: string, opts: { month?: string } = {}): Promise<ServerTraffic> {
        return this.http.get(`/hostwolf/servers/${enc(uuid)}/traffic`, { query: { month: opts.month } });
    }
    /** Outbound traffic of every server of the team in a month, with the total bill so far. */
    teamTraffic(opts: { month?: string } = {}): Promise<TeamTraffic> {
        return this.http.get('/hostwolf/traffic', { query: { month: opts.month } });
    }
    /**
     * Cities servers are sold in, with the monthly price per size. `autoscaling` tells whether
     * autoscaling may add servers of `size` (default `s`) there: use those ids in `allowed_cities`.
     * Every city also carries the real `hardware` of that size there (`kind: 'vps'` for a plain VPS,
     * which can run on a different machine than an app server in the same city).
     */
    regions(opts: { size?: ServerSize | (string & {}); kind?: 'app' | 'vps' } = {}): Promise<Regions> {
        return this.http.get('/hostwolf/regions', { query: { size: opts.size, kind: opts.kind } });
    }
}

// ---- Storage volumes ------------------------------------------------------------------------

/**
 * Block storage for purchased app servers and VPS (10-1000 GB, mounted at /mnt/volume-<id>).
 * Calls that raise the bill take `{ confirm: true }`; without it they throw a HostwolfAppsError
 * with code `confirm_required` and the price in `error.quote`, and nothing changes.
 */
export class VolumesResource extends Resource {
    /** Volumes of one purchased server (including ones you detached from it). Without a server: every volume of the team, like `hostwolf apps volumes list`. */
    list(serverUuid?: string, opts: { status?: string } = {}): Promise<Volume[]> {
        if (!serverUuid) return this.listAll(opts);
        return this.http.get(`/hostwolf/servers/${enc(serverUuid)}/volumes`);
    }
    /** Every volume of the team; `status: 'detached'` lists the detached ones (kept or detached by you). */
    listAll(opts: { status?: string } = {}): Promise<Volume[]> {
        return this.http.get('/hostwolf/volumes', { query: { status: opts.status } });
    }
    /** Any volume of the team by id, attached or detached. */
    get(volumeId: string): Promise<Volume> {
        return this.http.get(`/hostwolf/volumes/${enc(volumeId)}`);
    }
    /** Whether volumes can be added to the server, the sizes allowed there and the price of `sizeGb`. */
    offer(serverUuid: string, opts: { sizeGb?: number } = {}): Promise<VolumeOffer> {
        return this.http.get(`/hostwolf/servers/${enc(serverUuid)}/volumes/offer`, { query: { size_gb: opts.sizeGb } });
    }
    /**
     * Add a volume (billed hourly on the server's subscription). Needs `confirm: true`. The same
     * `idempotencyKey` never adds a second volume; one is generated when you leave it out.
     */
    create(serverUuid: string, input: CreateVolumeInput, opts: ConfirmOptions & { idempotencyKey?: string } = {}): Promise<Volume> {
        const key = opts.idempotencyKey ?? newKey();
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/volumes`, { ...input, ...(opts.confirm ? { confirm: true } : {}) },
            { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** Enlarge a volume (never shrinks; the file system grows online). Needs `confirm: true`. */
    resize(serverUuid: string, volumeId: string, sizeGb: number, opts: ConfirmOptions = {}): Promise<Volume> {
        return this.update(serverUuid, volumeId, { size_gb: sizeGb }, opts);
    }
    /** Turn nightly backups on (`confirm: true`: billed per GB stored) or off (the existing backups can no longer be restored). */
    setBackups(serverUuid: string, volumeId: string, on: boolean, opts: ConfirmOptions = {}): Promise<Volume> {
        return this.update(serverUuid, volumeId, { backups: on }, opts);
    }
    /** Let the volume grow by itself at 85% full up to `maxGb` (`confirm: true`), or turn that off with 0. */
    setAutogrow(serverUuid: string, volumeId: string, maxGb: number, opts: ConfirmOptions = {}): Promise<Volume> {
        return this.update(serverUuid, volumeId, { autogrow_max_gb: maxGb }, opts);
    }
    /** Change size, backups and auto-grow in one call. */
    update(serverUuid: string, volumeId: string, input: { size_gb?: number; backups?: boolean; autogrow_max_gb?: number }, opts: ConfirmOptions = {}): Promise<Volume> {
        return this.http.patch(`/hostwolf/servers/${enc(serverUuid)}/volumes/${enc(volumeId)}`, { ...input, ...(opts.confirm ? { confirm: true } : {}) });
    }
    /** Delete a volume and its files (an attached one through its server, a detached one directly). Needs `confirm: true`. */
    async delete(volumeId: string, opts: ConfirmOptions = {}): Promise<Volume> {
        needConfirm(opts, `delete the volume ${volumeId} and its files`);
        const volume = await this.get(volumeId);
        if (volume.status === 'detached' || !volume.server_uuid) return this.http.delete(`/hostwolf/volumes/${enc(volumeId)}`);
        return this.http.delete(`/hostwolf/servers/${enc(volume.server_uuid)}/volumes/${enc(volumeId)}`);
    }
    /**
     * Unmount and detach a volume from its server. It keeps its files and stays billed until you
     * `attach` it (to any of your servers in the same city) or delete it. Stop what writes to it first.
     */
    detach(serverUuid: string, volumeId: string): Promise<Volume> {
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/volumes/${enc(volumeId)}/detach`, { confirm: true });
    }
    /**
     * Attach a detached volume to a ready server of the team in the same city. A volume kept
     * after its server was deleted is billed again from now, so that needs `confirm: true`.
     */
    attach(volumeId: string, serverUuid: string, opts: ConfirmOptions = {}): Promise<Volume> {
        return this.http.post(`/hostwolf/volumes/${enc(volumeId)}/attach`, { server_uuid: serverUuid, ...(opts.confirm ? { confirm: true } : {}) });
    }
    /** Backups that can be restored, newest first (nightly, kept 7 days). */
    backups(volumeId: string): Promise<VolumeBackup[]> {
        return this.http.get(`/hostwolf/volumes/${enc(volumeId)}/backups`);
    }
    /** Start a backup now (backups must be on). */
    backupNow(serverUuid: string, volumeId: string): Promise<Volume> {
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/volumes/${enc(volumeId)}/backups`);
    }
    /**
     * Restore a backup into the volume itself (`same`: newer files are removed) or into a new volume
     * on the same server (`new`, billed like any volume). Both need `confirm: true`.
     */
    restore(serverUuid: string, volumeId: string, backupId: string, target: 'same' | 'new', opts: ConfirmOptions & { idempotencyKey?: string } = {}): Promise<Volume> {
        const key = opts.idempotencyKey ?? newKey();
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/volumes/${enc(volumeId)}/restore`,
            { backup_id: backupId, target, ...(opts.confirm ? { confirm: true } : {}) }, { headers: key ? { 'Idempotency-Key': key } : {} });
    }
    /** Restore a backup of a detached volume into a new volume on one of your servers in the same city. Needs `confirm: true`. */
    restoreDetached(volumeId: string, backupId: string, serverUuid: string, opts: ConfirmOptions & { idempotencyKey?: string } = {}): Promise<Volume> {
        const key = opts.idempotencyKey ?? newKey();
        return this.http.post(`/hostwolf/volumes/${enc(volumeId)}/restore`,
            { backup_id: backupId, server_uuid: serverUuid, ...(opts.confirm ? { confirm: true } : {}) }, { headers: key ? { 'Idempotency-Key': key } : {} });
    }
    /**
     * Poll until the volume reaches one of `states` (default ready). Throws code `volume_failed`
     * when it fails or is deleted, `timeout` when it takes longer than `timeoutMs` (default 10 min).
     * A volume keeps its last restore, so a failed one counts only when this wait saw it running or it
     * finished after the wait began. If you start waiting later, pass `restore` (the restore you mean).
     */
    async waitFor(volumeId: string, opts: { states?: string[]; timeoutMs?: number; intervalMs?: number; signal?: AbortSignal; restore?: { backup_id?: string | null; started_at?: string | null } | null } = {}): Promise<Volume> {
        const states = opts.states ?? ['ready'];
        const began = Date.now();
        const deadline = began + (opts.timeoutMs ?? 10 * 60_000);
        const meant = opts.restore;
        let sawRestore = false;
        for (;;) {
            if (opts.signal?.aborted) throw new HostwolfAppsError(0, 'Wait aborted', { code: 'aborted' });
            const volume = await patient(() => this.get(volumeId));
            // A restore starts as `pending` while the volume still reads `ready`.
            const restoring = volume.status === 'ready' && ['pending', 'running'].includes(volume.restore?.status as string);
            sawRestore ||= restoring || volume.status === 'restoring';
            const last = volume.restore;
            const ours = sawRestore
                || Date.parse(last?.finished_at ?? '') >= began
                || (!!meant && !!last && (started(meant) && started(last) ? meant.started_at === last.started_at : !!meant.backup_id && meant.backup_id === last.backup_id));
            if (volume.status === 'ready' && last?.status === 'failed' && ours) throw new HostwolfAppsError(0, `The restore of volume ${volumeId} failed.`, { code: 'volume_failed', body: volume });
            if (states.includes(volume.status) && !restoring) return volume;
            if (['failed', 'deleted'].includes(volume.status) && !states.includes(volume.status)) {
                throw new HostwolfAppsError(0, `Volume ${volumeId} is ${volume.status}.`, { code: 'volume_failed', body: volume });
            }
            const interval = opts.intervalMs ?? 5_000;
            if (Date.now() + interval > deadline) throw new HostwolfAppsError(0, `Volume ${volumeId} is still ${volume.status}.`, { code: 'timeout', body: volume });
            await new Promise((r) => setTimeout(r, interval));
        }
    }
}

// ---- VPS snapshots and automatic backups ----------------------------------------------------

/**
 * Snapshots of a VPS's own disk (not its storage volumes): at most 10 per VPS, billed per GB
 * stored each month. Restoring one replaces the VPS's disk and keeps its IP addresses.
 */
export class VpsSnapshotsResource extends Resource {
    /** Snapshots of one VPS (by its purchased-server uuid). */
    async list(serverUuid: string): Promise<VpsSnapshot[]> {
        return dataOf(await this.http.get(`/hostwolf/servers/${enc(serverUuid)}/snapshots`));
    }
    /**
     * Snapshots of one VPS plus `gb_month_price`: the price per GB stored per month of a snapshot,
     * the same for every VPS and city.
     */
    async listWithPrice(serverUuid: string): Promise<VpsSnapshotList> {
        const body = await this.http.get<any>(`/hostwolf/servers/${enc(serverUuid)}/snapshots`);
        return { data: dataOf<VpsSnapshot>(body), gb_month_price: body?.gb_month_price ?? null, currency: body?.currency ?? 'USD' };
    }
    /** Every snapshot of the team, including ones kept after their VPS was deleted. */
    async listTeam(): Promise<VpsSnapshot[]> {
        return dataOf(await this.http.get('/hostwolf/snapshots'));
    }
    /** One snapshot by id (`snap_…`). */
    get(snapshotId: string): Promise<VpsSnapshot> {
        return this.http.get(`/hostwolf/snapshots/${enc(snapshotId)}`);
    }
    /**
     * Take a snapshot of a ready VPS now (billed per GB stored from now). `name` defaults to
     * `snapshot-YYYYMMDD-HHMM`. The same `idempotencyKey` never takes a second snapshot; one is
     * generated when you leave it out. 409 `snapshot_limit` at 10 per VPS, `busy` while one is being taken.
     */
    create(serverUuid: string, input: { name?: string } = {}, opts: { idempotencyKey?: string } = {}): Promise<VpsSnapshot> {
        const key = opts.idempotencyKey ?? newKey();
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/snapshots`, input.name ? { name: input.name } : {},
            { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** Delete a snapshot for good; its billing stops. Needs `{ confirm: true }`; without it nothing is sent. */
    delete(snapshotId: string, opts: ConfirmOptions = {}): Promise<VpsActionResult> {
        needConfirm(opts, `delete the snapshot ${snapshotId} for good`);
        return this.http.delete(`/hostwolf/snapshots/${enc(snapshotId)}`, { body: { confirm: true }, idempotent: true });
    }
    /**
     * Replace the VPS's whole disk with the snapshot (it must fit the VPS's disk). Everything
     * written after the snapshot is lost; the IP addresses stay. Needs `{ confirm: true }`; without it
     * nothing is sent.
     */
    restore(serverUuid: string, snapshotId: string, opts: ConfirmOptions = {}): Promise<VpsActionResult> {
        needConfirm(opts, `replace the disk of ${serverUuid} with the snapshot ${snapshotId}`);
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/restore`, { snapshot_id: snapshotId, confirm: true });
    }
}

/**
 * Automatic backups of a VPS's disk, the same on every VPS: one every day, the last 2 are kept. They
 * cost `percent_of_vps_price` percent of the VPS's own monthly price. `run` asks for one now.
 */
export class VpsBackupsResource extends Resource {
    /** Whether backups are on, the extra monthly price and the backups that exist. */
    get(serverUuid: string): Promise<VpsBackups> {
        return this.http.get(`/hostwolf/servers/${enc(serverUuid)}/backups`);
    }
    /**
     * Turn automatic backups on. Without `confirm: true` nothing changes: the call throws a
     * HostwolfAppsError with code `confirm_required` and the extra monthly price in `error.quote`
     * (`{ monthly_price, currency }`). Show it, then call again with `confirm: true`.
     */
    enable(serverUuid: string, opts: ConfirmOptions = {}): Promise<VpsBackups> {
        return this.http.put(`/hostwolf/servers/${enc(serverUuid)}/backups`, { enabled: true, ...(opts.confirm === true ? { confirm: true } : {}) }, { idempotent: true });
    }
    /** Turn automatic backups off; the existing backups are deleted. Needs `{ confirm: true }`; without it nothing is sent. */
    disable(serverUuid: string, opts: ConfirmOptions = {}): Promise<VpsBackups> {
        needConfirm(opts, `turn automatic backups off for ${serverUuid} and delete its backups`);
        return this.http.put(`/hostwolf/servers/${enc(serverUuid)}/backups`, { enabled: false, confirm: true }, { idempotent: true });
    }
    /**
     * Replace the VPS's whole disk with one of its backups; everything written after it is lost, the
     * IP addresses stay. Needs `{ confirm: true }`; without it nothing is sent.
     */
    restore(serverUuid: string, backupId: string, opts: ConfirmOptions = {}): Promise<VpsActionResult> {
        needConfirm(opts, `replace the disk of ${serverUuid} with the backup ${backupId}`);
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/restore`, { backup_id: backupId, confirm: true });
    }
    /** Ask for a backup now. A refusal is the error the API sends. */
    run(serverUuid: string): Promise<{ status?: string; message?: string; error?: string; [key: string]: unknown }> {
        return this.http.post(`/hostwolf/servers/${enc(serverUuid)}/backups/run`);
    }
}

/** The reverse DNS (PTR) names of a VPS's addresses: what mail servers and some networks judge an address by. */
export class VpsRdnsResource extends Resource {
    /** Every address of the VPS with the name it resolves to, IPv4 first. Readable by every team member. */
    list(uuid: string): Promise<VpsRdnsList> {
        return this.http.get(`/hostwolf/vps/${enc(uuid)}/rdns`);
    }
    /**
     * Set the name `ip` resolves to. The A (IPv4) or AAAA (IPv6) record of `hostname` must already point
     * to `ip`, else the API answers 422 `rdns_forward_mismatch` (its message says what the name resolves
     * to). Owners and admins only. Returns the records after the change.
     */
    set(uuid: string, ip: string, hostname: string): Promise<VpsRdnsList> {
        return this.http.put(`/hostwolf/vps/${enc(uuid)}/rdns`, { ip, hostname }, { idempotent: true });
    }
    /** Drop the custom name of `ip`: the address resolves to its default name again. Returns the records after the change. */
    clear(uuid: string, ip: string): Promise<VpsRdnsList> {
        return this.http.delete(`/hostwolf/vps/${enc(uuid)}/rdns`, { query: { ip }, idempotent: true });
    }
}

/**
 * The SSH keys of one VPS. A key counts as `present` only when the VPS itself lists it after the change
 * (the API reads the keys back); `failed` keys carry the reason. Reading is open to every team member,
 * changes are for owners and admins.
 */
export class VpsKeysResource extends Resource {
    /** The keys Hostwolf knows on the VPS, plus `other` keys that were put there without Hostwolf. Answers what is stored: `refresh` asks the VPS. */
    list(uuid: string): Promise<VpsSshKeyList> {
        return this.http.get(`/hostwolf/vps/${enc(uuid)}/ssh-keys`);
    }
    /**
     * Write a key to the VPS: one of the team's keys (`{ key_id }`) or a pasted line (`{ public_key, name?, save_to_library? }`).
     * Returns the keys after the VPS read them back. Errors: 422 `bad_key`, `not_ready`; 409 `agent_offline`, `agent_too_old`, `timeout`, `busy`, `rescue_active`; 423 `abuse_suspended`; 503 (the key stays `pending`: call `refresh`).
     */
    async add(uuid: string, input: AddVpsSshKeyInput): Promise<VpsSshKeyList> {
        const body: Record<string, unknown> = {};
        if ('key_id' in input && input.key_id !== undefined) {
            if (!Number.isInteger(input.key_id) || input.key_id < 1) throw new Error('key_id must be the id of one of the team\'s SSH keys (sshKeys.list).');
            body.key_id = input.key_id;
        } else {
            const pasted = input as { public_key?: string; name?: string; save_to_library?: boolean };
            if (!pasted.public_key?.trim()) throw new Error('Pass key_id (a saved key) or public_key (an OpenSSH public key line).');
            body.public_key = pasted.public_key.trim();
            if (pasted.name !== undefined) body.name = pasted.name;
            if (pasted.save_to_library !== undefined) body.save_to_library = pasted.save_to_library;
        }
        return this.http.post(`/hostwolf/vps/${enc(uuid)}/ssh-keys`, body, { idempotent: true });
    }
    /**
     * Remove the key with this fingerprint (`SHA256:...`, from `list`: `keys` or `other`). Needs `{ confirm: true }`:
     * removing the last key you can sign in with locks you out (the API itself refuses to remove the very last key: 422 `last_key`).
     * Returns the keys after the VPS read them back.
     */
    async remove(uuid: string, fingerprint: string, opts?: ConfirmOptions): Promise<VpsSshKeyList> {
        if (!fingerprint?.trim()) throw new Error('Pass the fingerprint of the key (SHA256:...).');
        needConfirm(opts, `remove the key ${fingerprint.trim()} from ${uuid} (if it is the key you sign in with, you are locked out)`);
        return this.http.delete(`/hostwolf/vps/${enc(uuid)}/ssh-keys/${fingerprintPath(fingerprint)}`, { idempotent: true });
    }
    /** Ask the VPS to read its keys (it changes nothing) and bring the stored keys in line: use it after an order was built, or after a change that answered 503. */
    refresh(uuid: string): Promise<VpsSshKeyList> {
        return this.http.post(`/hostwolf/vps/${enc(uuid)}/ssh-keys/refresh`, undefined, { idempotent: true });
    }
}

/** `SHA256:ab+c/d` as the API writes it in a path: `+` becomes `-` and `/` becomes `_`. */
export function fingerprintPath(fingerprint: string): string {
    return enc(fingerprint.trim().replace(/\+/g, '-').replace(/\//g, '_'));
}

/** The team's SSH-key library: named public keys to pick when ordering a VPS (`ssh_key_ids`) or adding a key to a running one (`vps.keys.add`). */
export class SshKeysResource extends Resource {
    /** The team's keys, oldest first. Readable by every team member. */
    list(): Promise<TeamSshKeyList> {
        return this.http.get('/hostwolf/ssh-keys');
    }
    /** Save a public key under a name (unique per team; at most 50 keys). It changes no VPS. Owners and admins only. */
    async add(input: AddTeamSshKeyInput): Promise<TeamSshKey> {
        if (!input.name?.trim()) throw new Error('Pass a name for the key.');
        if (!input.public_key?.trim()) throw new Error('Pass the public key (an OpenSSH line).');
        const r = await this.http.post<{ key: TeamSshKey }>('/hostwolf/ssh-keys', { name: input.name.trim(), public_key: input.public_key.trim() });
        return r.key;
    }
    /** Remove a key from the team's list. It never touches a VPS that already has the key. Needs `{ confirm: true }`. */
    async delete(id: number, opts?: ConfirmOptions): Promise<{ deleted: boolean }> {
        needConfirm(opts, `delete the SSH key ${id} from the team's keys (VPSes that have it keep it)`);
        return this.http.delete(`/hostwolf/ssh-keys/${enc(String(id))}`, { idempotent: true });
    }
}

/** VPS extras: power and rebuild, `snapshots`, automatic `backups`, reverse DNS (`rdns`) and SSH `keys`. */
export class VpsResource extends Resource {
    readonly snapshots: VpsSnapshotsResource;
    readonly backups: VpsBackupsResource;
    readonly rdns: VpsRdnsResource;
    readonly keys: VpsKeysResource;
    constructor(http: HttpClient) {
        super(http);
        this.snapshots = new VpsSnapshotsResource(http);
        this.backups = new VpsBackupsResource(http);
        this.rdns = new VpsRdnsResource(http);
        this.keys = new VpsKeysResource(http);
    }
    /**
     * CPU, memory, disk and network history of a VPS over the last hour (`1h`, the default), day (`24h`) or
     * week (`7d`), measured by the agent on the VPS (so it means the same everywhere). At most 240 points
     * per series; a gap is a period without a sample, not a zero. Readable by every team member.
     */
    async metrics(uuid: string, opts: { range?: VpsMetricsRange } = {}): Promise<VpsMetrics> {
        const range = opts.range;
        if (range !== undefined && !['1h', '24h', '7d'].includes(range)) throw new Error('range is 1h, 24h or 7d.');
        return this.http.get(`/hostwolf/vps/${enc(uuid)}/metrics`, range ? { query: { range } } : undefined);
    }
    /**
     * Reboot, power off, power on, hard reset or rebuild a VPS. `rebuild` wipes the disk: pass `os`
     * and `{ confirm: true }`. `reset` force power-cycles a VPS that no longer answers to `reboot`:
     * everything in its RAM is lost, so it needs `{ confirm: true }` as well. Without that confirm,
     * nothing is sent. A locked server accepts only `poweroff`.
     */
    async action(uuid: string, input: VpsPowerAction): Promise<PurchasedServer> {
        if (input.action === 'rebuild') {
            if (!input.os?.trim()) throw new Error('Pass os to rebuild a VPS.');
            needConfirm({ confirm: input.confirm }, `rebuild ${uuid} and wipe its disk`);
        }
        if (input.action === 'reset') needConfirm({ confirm: input.confirm }, `hard reset ${uuid} (a forced power cycle: everything in its RAM is lost)`);
        const body: { action: VpsPowerAction['action']; os?: string; confirm?: true } = { action: input.action };
        if (input.os) body.os = input.os;
        if (input.confirm === true) body.confirm = true;
        return this.http.post(`/hostwolf/vps/${enc(uuid)}/actions`, body);
    }
    /**
     * Start (`enabled: true`) or leave rescue mode. Sign in with the VPS's SSH keys, or the web console.
     * An Idempotency-Key is generated when you leave it out; the same key never switches twice.
     */
    rescue(uuid: string, enabled: boolean, opts: { idempotencyKey?: string } = {}): Promise<{ rescue: string; login: 'keys' }> {
        return this.http.post(`/hostwolf/vps/${enc(uuid)}/rescue`, { enabled }, { headers: { 'Idempotency-Key': idempotencyKey(opts.idempotencyKey) }, idempotent: true });
    }
}

/** Abuse reports matched to this team's servers and abuse notices about its slices. */
export class AbuseCasesResource extends Resource {
    /** Newest first. `status` is `open`, `resolved`, `suspended` or `released`; `scope` limits the list to `server` or `slice` cases; `sliceId`, `workspace` and `type` pick slice cases. */
    list(opts: { status?: 'open' | 'resolved' | 'suspended' | 'released'; scope?: 'server' | 'slice'; sliceId?: string; workspace?: string; type?: SliceAbuseType } = {}): Promise<AbuseCaseList> {
        return this.http.get('/hostwolf/abuse-cases', { query: { status: opts.status, scope: opts.scope, slice_id: opts.sliceId, workspace: opts.workspace, type: opts.type } });
    }
    get(id: string): Promise<AnyAbuseCase> {
        return this.http.get(`/hostwolf/abuse-cases/${enc(id)}`);
    }
    /**
     * Close an open case before its deadline. The server stays running.
     * `action_taken` is what you did; it is kept so the report can be answered.
     */
    resolve(id: string, input: ResolveAbuseCaseInput): Promise<AbuseCase> {
        return this.http.post(`/hostwolf/abuse-cases/${enc(id)}/resolve`, input);
    }
    /**
     * Answer an abuse notice about a slice, once, before its deadline: the slice keeps running. Both `action_taken` and `tenant_ref` (your reference of the end-user) are required.
     * Errors: 409 `case_closed` (no longer open), 409 `not_ackable` (a legal or confirmed report, or a repeat on the same slice or end-user soon after an earlier notice: the slice is stopped at the deadline), 422.
     */
    ack(id: string, input: AckAbuseCaseInput): Promise<SliceAbuseCase> {
        return this.http.post(`/hostwolf/abuse-cases/${enc(id)}/ack`, input);
    }
}

/** Limit tiers: your limits with used/max, the rules for the next tier, and the request form. */
export class LimitsResource extends Resource {
    /** Tier, every limit with its max and what is used, and the next tier's rules (each marked met or not). */
    get(): Promise<Limits> {
        return this.http.get('/hostwolf/limits');
    }
    /** Ask a person for more. 202, then poll getRequest. 3 requests a day per team. `trusted`/`free` classes and `internet` egress are only granted this way. */
    request(input: LimitRequestInput): Promise<LimitRequest> {
        return this.http.post('/hostwolf/limits/requests', { limit: input.limit, requested: input.requested, reason: input.reason, use_case: input.useCase });
    }
    getRequest(id: string): Promise<LimitRequest> {
        return this.http.get(`/hostwolf/limits/requests/${enc(id)}`);
    }
}

/** Team lifecycle webhook. The signing secret is returned only when it is created or rotated. */
/** A URL the API shortened for a token without `read:sensitive` (`https://host/***`) is not the saved URL: never send it back. */
function refuseRedactedUrl(url: string | null | undefined): void {
    if (typeof url === 'string' && /\/\*\*\*$/.test(url)) {
        throw new Error('That URL is shortened (https://host/***) because the token cannot read secrets. Send the full URL, or leave it out where the call keeps the saved one.');
    }
}

export interface WaitForAccountExportOptions {
    /** Pause between checks in ms (default 3000). */
    intervalMs?: number;
    /** Give up after this many ms with code `timeout` (default 600 000: ten minutes). */
    timeoutMs?: number;
}

/**
 * Account data exports: a ZIP of JSON and CSV files with your account's data (scope `user`) or your team's (scope
 * `team`, owners only), never a secret value. One request per 24 hours per scope (429 says when the next one is allowed).
 */
export class AccountExportsResource extends Resource {
    /** Ask for an export. It is built in the background (status `queued`); `waitUntilReady` follows it and a mail with the link is sent when it is ready. 429 when this scope was requested in the last 24 hours, 403 for `team` when you are not the team owner. */
    request(scope: AccountExportScope): Promise<AccountExport> {
        if (scope !== 'user' && scope !== 'team') throw new HostwolfAppsError(0, "scope must be 'user' or 'team'.", { code: 'validation_failed' });
        return this.http.post('/account/exports', { scope });
    }
    /** Your exports (both scopes), newest first, at most 50. */
    list(): Promise<AccountExport[]> {
        return this.http.get('/account/exports');
    }
    /** One export: its status and, while `ready`, the signed `download_url`. */
    get(id: string): Promise<AccountExport> {
        return this.http.get(`/account/exports/${enc(id)}`);
    }
    /**
     * Poll until the export is `ready` and return it (with `download_url`). Throws code `export_failed` (with the reason)
     * when it failed, `export_expired` when it expired, `timeout` after `timeoutMs`.
     */
    async waitUntilReady(id: string, opts: WaitForAccountExportOptions = {}): Promise<AccountExport> {
        const interval = opts.intervalMs ?? 3000;
        const deadline = Date.now() + (opts.timeoutMs ?? 600_000);
        for (;;) {
            const e = await this.get(id);
            if (e.status === 'ready') return e;
            if (e.status === 'failed') throw new HostwolfAppsError(0, `The export failed: ${e.error || 'no reason given'}. Request a new one.`, { code: 'export_failed', body: e });
            if (e.status === 'expired') throw new HostwolfAppsError(0, 'The export expired. Request a new one.', { code: 'export_expired', body: e });
            if (Date.now() + interval > deadline) throw new HostwolfAppsError(0, `The export is still ${e.status} after the wait; check it again with get('${id}').`, { code: 'timeout', body: e });
            await new Promise((r) => setTimeout(r, interval));
        }
    }
    /** Wait until the export is ready and return its signed download link (valid without a token until `expires_at`). */
    async downloadUrl(id: string, opts: WaitForAccountExportOptions = {}): Promise<string> {
        const e = await this.waitUntilReady(id, opts);
        if (!e.download_url) throw new HostwolfAppsError(0, 'The export is ready but has no download link; request it again with get().', { code: 'server_error', body: e });
        return e.download_url;
    }
    /**
     * Wait until the export is ready and save the ZIP to `path` (Node.js). The API token is not sent to the link. The file
     * is written next to the target and moved into place only when complete (mode 0600), so a failure leaves no partial file.
     */
    async downloadTo(id: string, path: string, opts: WaitForAccountExportOptions = {}): Promise<{ path: string; bytes: number }> {
        const link = await this.downloadUrl(id, opts);
        const res = await this.http.openSigned(link, { timeoutMs: FILE_TIMEOUT_MS });
        const { createWriteStream } = await import('node:fs');
        const { rename, rm } = await import('node:fs/promises');
        const { Readable } = await import('node:stream');
        const { pipeline } = await import('node:stream/promises');
        const part = `${path}.part-${process.pid}-${Date.now()}`;
        let bytes = 0;
        try {
            if (!res.body) throw new HostwolfAppsError(0, 'The download answered without a body.', { code: 'network_error' });
            const counted = Readable.fromWeb(res.body as any);
            counted.on('data', (chunk: Uint8Array) => { bytes += chunk.length; });
            await pipeline(counted, createWriteStream(part, { mode: 0o600 }));
            await rename(part, path);
        } catch (err) {
            await rm(part, { force: true });
            throw err;
        }
        return { path, bytes };
    }
}

export class WebhooksResource extends Resource {
    get(): Promise<WebhookSettings> {
        return this.http.get('/hostwolf/webhooks');
    }
    /** Replace the webhook. `secret` is on the answer only when a new secret was generated. */
    async set(input: WebhookInput): Promise<WebhookSettings> {
        refuseRedactedUrl(input.url);
        return this.http.put('/hostwolf/webhooks', input, { idempotent: true });
    }
    /** Generate a new signing secret. The previous secret stops working. Pass the current url, events and enabled, or leave them out to keep what is saved. */
    async rotate(input?: Omit<WebhookInput, 'rotate'>): Promise<WebhookSettings> {
        const current: Omit<WebhookInput, 'rotate'> & { url_redacted?: boolean } = input ?? (await this.get());
        if (!input && current.url_redacted) {
            throw new Error('This token cannot read the webhook URL (it is shortened to https://host/***), so rotate needs it: pass { url, enabled, events }.');
        }
        return this.set({ url: current.url, enabled: current.enabled, events: current.events, rotate: true });
    }
    /** Turn the webhook off and forget its URL. Past deliveries stay. */
    delete(): Promise<WebhookSettings> {
        return this.http.delete('/hostwolf/webhooks');
    }
    /** Send one signed `webhook.test` event to the saved URL. */
    test(): Promise<WebhookDelivery> {
        return this.http.post('/hostwolf/webhooks/test');
    }
    /** Your team's price-change events, oldest first (`price.notice`, `price.notice_withdrawn`, `price.applied`): page with `after` (the id of the last event you have). */
    events(opts: { after?: string; limit?: number; types?: string[] } = {}): Promise<TeamEventPage> {
        return this.http.get('/hostwolf/events', { query: { after: opts.after, limit: opts.limit, types: opts.types?.join(',') } });
    }
    /** Recent deliveries, newest first. `perPage` is 1 to 100 (default 25). */
    deliveries(opts: { perPage?: number } = {}): Promise<WebhookDeliveryPage> {
        return this.http.get('/hostwolf/webhooks/deliveries', { query: { per_page: opts.perPage } });
    }
    /** Send a past delivery again to the current URL. */
    redeliver(id: string): Promise<WebhookDelivery> {
        return this.http.post(`/hostwolf/webhooks/deliveries/${enc(id)}/redeliver`);
    }
}

export class AutoRechargeResource extends Resource {
    get(): Promise<AutoRecharge> {
        return this.http.get('/hostwolf/billing/auto-recharge');
    }
    /** Turn auto-recharge on or off. When the balance falls under the threshold the team admins are emailed a payment link for the amount; nothing is charged until it is paid. Amounts are cents. No saved card is needed to turn it on; saving a card is optional and only the console does it (the "This month's spend" page, section Auto-recharge, button "Save a card (optional)"). */
    set(input: AutoRechargeInput): Promise<AutoRecharge> {
        return this.http.put('/hostwolf/billing/auto-recharge', input, { idempotent: true });
    }
}

export class SpendAlertsResource extends Resource {
    get(): Promise<SpendAlerts> {
        return this.http.get('/hostwolf/billing/alerts');
    }
    /**
     * Each amount is a dollar string or null (off), from 0.50 to 100000. `channels` picks where the
     * alerts go (email, webhook, discord, slack, telegram); leave it out to keep the selection. Channels
     * other than email must already be set up in the team's notification settings.
     */
    set(input: SpendAlertsInput): Promise<SpendAlerts> {
        return this.http.put('/hostwolf/billing/alerts', input, { idempotent: true });
    }
}

/** Billing settings. `autoRecharge` emails a one-click payment link that adds account credit once it is paid. */
/** Customer incidents: what is wrong, where, and what it means for new orders. */
export class IncidentsResource extends Resource {
    /** Open incidents and the ones resolved in the last 30 days, newest first. `lang`: en, de, fr, es or fi. */
    async list(opts: { status?: 'open' | 'resolved'; product?: Incident['product']; lang?: 'en' | 'de' | 'fr' | 'es' | 'fi' } = {}): Promise<Incident[]> {
        const r = await this.http.get<{ incidents: Incident[] }>('/hostwolf/incidents', { query: { status: opts.status, product: opts.product, lang: opts.lang } });
        return r.incidents;
    }
    /** One incident with its updates, and whether your team has a resource it touches. */
    get(id: string, opts: { lang?: 'en' | 'de' | 'fr' | 'es' | 'fi' } = {}): Promise<Incident> {
        return this.http.get(`/hostwolf/incidents/${enc(id)}`, { query: { lang: opts.lang } });
    }
}

export class BillingResource extends Resource {
    readonly autoRecharge: AutoRechargeResource;
    readonly spendAlerts: SpendAlertsResource;
    constructor(http: HttpClient) {
        super(http);
        this.autoRecharge = new AutoRechargeResource(http);
        this.spendAlerts = new SpendAlertsResource(http);
    }
    /** Balance, what has been used, and the ledger. Newest entries first. */
    credit(opts: { page?: number; perPage?: number } = {}): Promise<CreditLedger> {
        return this.http.get('/hostwolf/billing/credit', { query: { page: opts.page, per_page: opts.perPage } });
    }
    /** The credit balance, what is held back, what is left to use and the auto-recharge threshold: one small read, no ledger. */
    balance(): Promise<CreditBalance> {
        return this.http.get('/hostwolf/billing/balance');
    }
    /** Create a checkout link. The human must open it to pay; no charge is made here. */
    topUp(input: { amountCents: number; idempotencyKey?: string }): Promise<CreditTopUp> {
        return this.http.post('/hostwolf/billing/top-up', { amount_cents: input.amountCents }, { headers: { 'Idempotency-Key': idempotencyKey(input.idempotencyKey) }, idempotent: true });
    }
    /** Invoices and credit top-ups, newest first. */
    invoices(opts: { limit?: number; startingAfter?: string } = {}): Promise<BillingInvoicePage> {
        return this.http.get('/hostwolf/billing/invoices', { query: { limit: opts.limit, starting_after: opts.startingAfter } });
    }
    /** This month's estimated spend. */
    usage(): Promise<SpendSummary> {
        return this.http.get('/billing/usage');
    }
    /**
     * The team's plans and payment status at a glance: one entry per server, the next invoice
     * date and whether anything is past due. Cached 10 minutes server-side; `degraded: true`
     * means Stripe was unreachable for some plans — a `none` status or a missing date then
     * means unknown, not "no plan".
     */
    summary(): Promise<BillingSummary> {
        return this.http.get('/hostwolf/billing/summary');
    }
    /**
     * Use the card already saved on the billing account for auto-recharge. It only picks a card the account already has from an earlier payment (422 when there is none); a new card is saved in the console ("This month's spend" page, section Auto-recharge), not through the SDK. Auto-recharge works without a card.
     * Nothing is charged: auto-recharge only emails a payment link when the balance falls below the threshold. No card number is sent or returned.
     */
    useSavedCard(): Promise<AutoRecharge> {
        return this.http.post('/hostwolf/billing/auto-recharge/card');
    }
    /** Hosted page where invoices and payment methods are listed. */
    portal(): Promise<{ url: string }> {
        return this.http.post('/hostwolf/billing/portal');
    }
}

/** Production alerts: which events email owners and admins, and an optional alert webhook. */
export class AlertsResource extends Resource {
    /** 404 when production alerts are turned off for this team. */
    get(): Promise<ProductionAlerts> {
        return this.http.get('/hostwolf/alerts');
    }
    /**
     * Replaces the settings. `events` must include every kind except `vps_down` and `vps_disk`, which keep
     * their value when left out. Omit `url`, `vps_disk_percent` (50 to 99) or `vps_down_minutes` (2 to 60) to keep the saved one.
     */
    async set(input: ProductionAlertsInput): Promise<ProductionAlerts> {
        const missing = PRODUCTION_ALERT_EVENTS.filter((kind) => typeof input.events?.[kind] !== 'boolean');
        const known = [...PRODUCTION_ALERT_EVENTS, ...VPS_ALERT_EVENTS] as readonly string[];
        const extra = Object.keys(input.events ?? {}).filter((kind) => !known.includes(kind));
        const notBool = VPS_ALERT_EVENTS.filter((kind) => input.events?.[kind] !== undefined && typeof input.events[kind] !== 'boolean');
        if (missing.length || extra.length || notBool.length) throw new Error(`events must set every production alert (${PRODUCTION_ALERT_EVENTS.join(', ')}); ${VPS_ALERT_EVENTS.join(' and ')} are optional`);
        if (input.vps_disk_percent !== undefined && !(Number.isInteger(input.vps_disk_percent) && input.vps_disk_percent >= 50 && input.vps_disk_percent <= 99)) throw new Error('vps_disk_percent is a whole number from 50 to 99.');
        if (input.vps_down_minutes !== undefined && !(Number.isInteger(input.vps_down_minutes) && input.vps_down_minutes >= 2 && input.vps_down_minutes <= 60)) throw new Error('vps_down_minutes is a whole number from 2 to 60.');
        refuseRedactedUrl(input.url);
        const body: Record<string, unknown> = { events: input.events, email: input.email, webhook: input.webhook };
        if (input.url !== undefined) body.url = input.url;
        if (input.vps_disk_percent !== undefined) body.vps_disk_percent = input.vps_disk_percent;
        if (input.vps_down_minutes !== undefined) body.vps_down_minutes = input.vps_down_minutes;
        return this.http.put('/hostwolf/alerts', body, { idempotent: true });
    }
}

/** The team's private network between its own servers. */
export class PrivateNetworkResource extends Resource {
    get(): Promise<PrivateNetwork> {
        return this.http.get('/hostwolf/private-network');
    }
    /** `enabled: false` disconnects every server. */
    set(enabled: boolean): Promise<PrivateNetwork> {
        return this.http.put('/hostwolf/private-network', { enabled }, { idempotent: true });
    }
}

// ---- Managed databases ------------------------------------------------------------------

export class ManagedDatabasesResource extends Resource {
    list(): Promise<ManagedDatabase[]> {
        return this.http.get('/managed-databases');
    }
    /** Engines, tiers, and the team's app servers and database servers with their room. */
    catalog(): Promise<ManagedDatabaseCatalog> {
        return this.http.get('/managed-databases/catalog');
    }
    get(uuid: string): Promise<ManagedDatabase> {
        return this.http.get(`/managed-databases/${enc(uuid)}`);
    }
    /**
     * Create a managed database on one of the team's app servers (`placement.kind:
     * 'included'`, free) or on a team database server (`'own'`). Pass the same
     * `idempotencyKey` (a UUID) when retrying: one key never creates a second
     * database. One is generated when you leave it out.
     *
     * `placement.kind: 'new'` (`size`, `city` from `catalog().database_server_options`) orders a database server
     * together with the database, billed from account credit; the database itself is free on it. Without
     * `confirm: true` nothing is created: the call throws 422 `confirm_required` and `error.quote` holds the
     * server's price. Show it, then call again with `confirm: true` and `expected_monthly_price` (the quote's
     * `monthly_price`; refused with 422 when the server now costs more). No credit is 402 `insufficient_credit`.
     */
    create(input: { engine: string; version?: '16' | '17'; extensions?: ('vector' | 'postgis' | 'pg_trgm' | 'uuid-ossp' | 'citext' | 'hstore' | 'pgcrypto' | 'unaccent' | 'pg_stat_statements')[]; tier: string; placement: { kind: 'included' | 'own' | 'new'; server_uuid?: string; server_id?: string; size?: import('./types.js').ServerSize | (string & {}); city?: string }; confirm?: boolean; expected_monthly_price?: number; /** The most you accept to pay per month (with placement `new`, or growable storage): a higher live price is refused with 409 `price_changed`. */ max_price_monthly?: number; name?: string; /** 'required': refuse (409 `endpoint_tier_unavailable`) where the database server's location does not offer the endpoint tier, instead of running on the direct path. Default 'auto'. */ endpoint_tier?: 'auto' | 'required'; /** true: every address may connect (the password and TLS are the only gate). Default (omitted): only your team's own servers; add other addresses with `setTrustedSources`. */ open_to_everyone?: boolean }, opts: { idempotencyKey?: string } = {}): Promise<ManagedDatabase> {
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post('/managed-databases', input, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** Adds extensions as the database administrator; never removes customer objects. */
    enableExtensions(uuid: string, extensions: ('vector' | 'postgis' | 'pg_trgm' | 'uuid-ossp' | 'citext' | 'hstore' | 'pgcrypto' | 'unaccent' | 'pg_stat_statements')[], opts: { idempotencyKey?: string; confirmRestart?: boolean } = {}): Promise<ManagedDatabaseOperation> {
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/extensions`, { extensions, ...(opts.confirmRestart ? { confirm_restart: true } : {}) }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * What upgrading this Postgres 16 database to 17 would do: free, how long writes pause
     * (`downtime_seconds`, longer for bigger databases) and whether the server has room for the
     * copy. Changes nothing. Throws (422) when the database cannot be upgraded: already 17, high
     * availability, not Postgres.
     */
    upgradeQuote(uuid: string): Promise<ManagedDatabaseUpgradeQuote> {
        return this.http.get(`/managed-databases/${enc(uuid)}/upgrade-quote`);
    }
    /**
     * Upgrade a Postgres 16 database to 17: its data is copied into a new 17 database on the same
     * server, checked row by row, then switched over under the same address, login and apps. The
     * database does not accept writes meanwhile: several minutes for a small one, much longer for a big one (see `upgradeQuote`). If anything does not
     * match it stays on 16 untouched. A copy taken at the start is kept 7 days as a restore point
     * (it restores into a new Postgres 16 database). `confirm: true` after showing the customer the
     * quote; follow it with `waitUntilReady` and check `version`. Pass the same `idempotencyKey` when retrying.
     */
    upgrade(uuid: string, opts: { confirm: boolean; idempotencyKey?: string; executionMode?: 'live' | 'paused' }): Promise<ManagedDatabaseOperation> {
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true } after showing the customer the upgradeQuote.', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/upgrade`, { to: '17', confirm: true, ...(opts.executionMode ? { execution_mode: opts.executionMode } : {}) }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * Poll until the database is `ready` (new databases take a few minutes).
     * Throws (code `database_failed` or `timeout`) otherwise.
     */
    async waitUntilReady(uuid: string, opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {}): Promise<ManagedDatabase> {
        const deadline = Date.now() + (opts.timeoutMs ?? 15 * 60_000);
        for (;;) {
            if (opts.signal?.aborted) throw new HostwolfAppsError(0, 'Wait aborted', { code: 'aborted' });
            const db = await patient(() => this.get(uuid));
            if (db.status === 'ready') return db;
            if (['failed', 'error', 'deleted', 'deleting'].includes(db.status)) {
                throw new HostwolfAppsError(0, `Database ${uuid} is ${db.status}.`, { code: 'database_failed', body: db });
            }
            const interval = opts.intervalMs ?? 10_000;
            if (Date.now() + interval > deadline) throw new HostwolfAppsError(0, `Database ${uuid} is still ${db.status}.`, { code: 'timeout', body: db });
            await new Promise((r) => setTimeout(r, interval));
        }
    }
    /**
     * The connection URLs including the password. Needs a token with `read:sensitive`.
     * `url` is the one to use in your app (for SQL databases it equals `direct_url`: connections are direct); `direct_url` reaches the
     * engine itself, for migrations, LISTEN/NOTIFY, session settings and long transactions.
     * Postgres: both use `sslmode=require`; `verified_url` / `verified_direct_url` also check the server certificate.
     */
    connection(uuid: string): Promise<ManagedDatabaseConnection> {
        return this.http.get(`/managed-databases/${enc(uuid)}/connection`);
    }
    /**
     * Save the URL on an app as DATABASE_URL and the direct one as DATABASE_DIRECT_URL
     * (Redis: REDIS_URL). Redeploy the app afterwards. It never replaces a variable silently: when
     * the app already has one of them with another value, nothing is saved and the call throws code
     * `conflict` (409) with `error.conflicts` and `error.suggestedEnvKey`. Pass `envKey` to save under
     * another name (`DATABASE_URL_2` also saves `DATABASE_DIRECT_URL_2`), or `overwrite: true`.
     */
    attach(uuid: string, applicationUuid: string, opts: AttachDatabaseOptions = {}): Promise<{ message: string; env_key: string; env_keys?: string[]; hint?: string | null }> {
        return this.http.post(`/managed-databases/${enc(uuid)}/attach`, {
            application_uuid: applicationUuid,
            ...(opts.envKey ? { env_key: opts.envKey } : {}),
            ...(opts.overwrite ? { overwrite: true } : {}),
        });
    }
    /** Newest first; pass each opaque ID unchanged, including safety-/deleted- prefixes. */
    restorePoints(uuid: string): Promise<import('./types.js').ManagedDatabaseRestorePoint[]> {
        return this.http.get(`/managed-databases/${enc(uuid)}/restore-points`);
    }
    /**
     * Restore a restore point (`restorePoints`; pass its id unchanged). `target: 'new'` (default) makes a new database: give `placement`
     * (`{ kind: 'included', server_uuid }` an app server, or `{ kind: 'own', server_id }` a database server), and optionally `tier`, `name`
     * and `storage`; it needs the `billing` token ability as well as `write`. `target: 'same'` overwrites this database after a verified safety
     * copy and needs `confirm: true`. Pass the same `idempotencyKey` when retrying. Follow it with `waitUntilReady`.
     */
    restore(uuid: string, input: { pointId: string; target?: 'new' | 'same'; placement?: { kind: 'included'; server_uuid: string } | { kind: 'own'; server_id: string }; tier?: string; name?: string; storage?: 'disk' | 'growable'; growMaxGb?: number; confirm?: boolean }, opts: { idempotencyKey?: string } = {}): Promise<ManagedDatabase> {
        const target = input.target ?? 'new';
        if (target === 'same' && input.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true }: restoring over the same database replaces its data (a verified safety copy is taken first).', { code: 'confirm_required' });
        if (target === 'new' && !input.placement) throw new HostwolfAppsError(0, 'A restore into a new database needs a placement: { kind: "included", server_uuid } or { kind: "own", server_id }.', { code: 'placement_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/restore`, {
            point_id: input.pointId,
            target,
            ...(target === 'new' ? { placement: input.placement } : {}),
            ...(input.tier ? { tier: input.tier } : {}),
            ...(input.name ? { name: input.name } : {}),
            ...(input.storage ? { storage: input.storage } : {}),
            ...(input.growMaxGb !== undefined ? { grow_max_gb: input.growMaxGb } : {}),
            ...(target === 'same' ? { confirm: true } : {}),
        }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** Start an extra backup now (nightly backups run anyway). */
    backup(uuid: string): Promise<Message> {
        return this.http.post(`/managed-databases/${enc(uuid)}/backups`);
    }
    /**
     * The price and write pause of moving this database to another placement: a team
     * app server or database server (free), or a new database server (`kind: 'new'`
     * with `size` (any server size: s, m, l, xl, ds, dm, dl, dxl) and `city` — its price is the database server price of that size in that city, the same as `catalog().database_server_options`). Valid for 15 minutes.
     */
    moveQuote(uuid: string, target: MoveTarget): Promise<ManagedDatabaseMoveQuote> {
        return this.http.post(`/managed-databases/${enc(uuid)}/move-quote`, { target });
    }
    /**
     * Move the database the way moveQuote described; a fresh quote is taken when the
     * move starts, so the price is never stale. `confirm: true` after showing the
     * customer the quote. Writes pause while the data is copied (about a minute per
     * GB); the connection URL never changes; a failed move is never billed. Pass the
     * same `idempotencyKey` when retrying.
     */
    async move(uuid: string, target: MoveTarget, opts: { confirm: boolean; idempotencyKey?: string; executionMode?: 'live' | 'paused' }): Promise<ManagedDatabaseMoveResult> {
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true } after showing the customer the moveQuote price.', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/move`, { target, confirm: true, ...(opts.executionMode ? { execution_mode: opts.executionMode } : {}) }, { headers: { 'Idempotency-Key': key } });
    }
    /**
     * What turning on high availability for this database costs: its server stays and two
     * more of the same size in the same city are added. Changes nothing. Throws (422, with the
     * reason in the message) when the database cannot get it: already highly available, not on
     * its own database server, other databases on that server, Postgres 17 (a 422 whose `isHaRequiresPostgres16` is
     * true: create a new Postgres 16 database with high availability and move the data into it).
     */
    haQuote(uuid: string): Promise<ManagedDatabaseHaQuote> {
        return this.http.get(`/managed-databases/${enc(uuid)}/ha-quote`);
    }
    /**
     * Turn on high availability: the database becomes a three-server cluster and keeps working
     * meanwhile (several minutes; follow it with `ha` or `waitUntilHaReady`). The connection URL
     * never changes. PostgreSQL confirms a write once a second server holds it; Valkey and Redis
     * replicate asynchronously and can lose the last writes on a server failure. `confirm: true`
     * after showing the customer the `haQuote` prices; send its `total_monthly_price` as
     * `expectedTotalPrice` and nothing is ordered when the price is now higher. Pass the same
     * `idempotencyKey` when retrying. Needs the `billing` token ability as well as `write`.
     * A Postgres 17 database cannot be converted: the call rejects with a 422 `HostwolfAppsError` whose
     * `isHaRequiresPostgres16` is true (`error_code` `ha_requires_postgres_16`; nothing is ordered). Create a
     * new Postgres 16 database with high availability and move the data into it (backup and restore, or
     * pg_dump and pg_restore).
     */
    enableHa(uuid: string, opts: { confirm: boolean; expectedTotalPrice?: number; maxPriceMonthly?: number; idempotencyKey?: string }): Promise<ManagedDatabaseHaChange> {
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true } after showing the customer the haQuote prices.', { code: 'confirm_required' });
        if (opts.expectedTotalPrice !== undefined && !(opts.expectedTotalPrice >= 0)) throw new HostwolfAppsError(0, 'expectedTotalPrice must be 0 or more (the total_monthly_price of the quote you showed).', { code: 'invalid_price' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/ha`, { confirm: true, ...(opts.expectedTotalPrice !== undefined ? { expected_total_price: opts.expectedTotalPrice } : {}), ...(opts.maxPriceMonthly !== undefined ? { max_price_monthly: opts.maxPriceMonthly } : {}) },
            { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * The high availability state of a database: its servers, which one is the leader, and a
     * running change. 404 for a database without high availability.
     */
    ha(uuid: string): Promise<ManagedDatabaseHa> {
        return this.http.get(`/managed-databases/${enc(uuid)}/ha`);
    }
    /**
     * Poll until high availability is `ready` (a conversion takes several minutes).
     * Throws (code `database_failed` or `timeout`) otherwise.
     */
    async waitUntilHaReady(uuid: string, opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {}): Promise<ManagedDatabaseHa> {
        const deadline = Date.now() + (opts.timeoutMs ?? 20 * 60_000);
        for (;;) {
            if (opts.signal?.aborted) throw new HostwolfAppsError(0, 'Wait aborted', { code: 'aborted' });
            const ha = await patient(() => this.ha(uuid));
            if (ha.status === 'ready') return ha;
            if (['failed', 'deleted', 'deleting', 'suspended', 'unavailable'].includes(ha.status)) {
                throw new HostwolfAppsError(0, `High availability of ${uuid} is ${ha.status}.`, { code: 'database_failed', body: ha });
            }
            const interval = opts.intervalMs ?? 10_000;
            if (Date.now() + interval > deadline) throw new HostwolfAppsError(0, `High availability of ${uuid} is still ${ha.status}.`, { code: 'timeout', body: ha });
            await new Promise((r) => setTimeout(r, interval));
        }
    }
    /**
     * A planned leader change ("make leader"): `candidate` is the `server_id` of the member to
     * make the leader, from `ha(uuid).members`. It must be a ready replica with `synchronous:
     * true` (the only one that holds every write); the server that leads already is answered as
     * done. Open connections are closed and the app reconnects (about a minute); `ha` in the answer
     * shows the leader now or the change running. A disruptive change: `confirm: true`. Pass the
     * same `idempotencyKey` when retrying.
     */
    switchover(uuid: string, candidate: string, opts: { confirm: boolean; idempotencyKey?: string }): Promise<ManagedDatabaseHaChange> {
        if (!candidate || typeof candidate !== 'string') throw new HostwolfAppsError(0, 'Pass the server_id of the member to make the leader (ha(uuid).members) as candidate.', { code: 'invalid_candidate' });
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true } after telling the customer that open connections are closed.', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/ha/switchover`, { candidate, confirm: true }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * The earliest and latest time this database can be restored to (UTC). `supported` is false,
     * with a `reason`, for anything but a standalone PostgreSQL database on your own database server.
     */
    restoreWindow(uuid: string): Promise<import('./types.js').ManagedDatabaseRestoreWindow> {
        return this.http.get(`/managed-databases/${enc(uuid)}/restore-window`);
    }
    /**
     * Restore to a point in time (`targetTime` inside `restoreWindow`): `target: 'new'` makes a new
     * database next to this one (same server and size, billed like any database; `name` is optional:
     * lowercase letters, digits and underscores; anything else is refused with a 422 whose `body.errors.name[0]` names the name to use), `target: 'in_place'`
     * replaces this database's data after a safety copy and needs `confirm: true`. Follow the
     * returned `operation_id` with `operation`. The API needs the Idempotency-Key to be a UUID:
     * one is generated; pass the same `idempotencyKey` when retrying.
     */
    restoreToTime(uuid: string, opts: { targetTime: string | Date; target: 'new' | 'in_place'; name?: string; confirm?: boolean; idempotencyKey?: string }): Promise<import('./types.js').ManagedDatabaseRestoreStarted> {
        if (opts.target === 'in_place' && opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true }: an in-place restore replaces the data of this database (a safety copy is taken first).', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        if (key !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) throw new HostwolfAppsError(0, 'The Idempotency-Key of a point-in-time restore must be a UUID.', { code: 'invalid_idempotency_key' });
        const time = opts.targetTime instanceof Date ? opts.targetTime.toISOString() : opts.targetTime;
        return this.http.post(`/managed-databases/${enc(uuid)}/restore-to-time`,
            { target_time: time, target: opts.target, ...(opts.target === 'in_place' ? { confirm: true } : {}), ...(opts.name ? { name: opts.name } : {}) },
            { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * Change the password of a database; it keeps running and its user name, host and port stay the same. The new
     * password is not in the answer: read it with `connection`. Apps attached with `attach` get it in their saved
     * variables when the reset has finished; `apps_to_redeploy` lists them (redeploy them). Apps that hold their own
     * copy of the URL are yours to update. A high-availability database is refused (409 `not_available_for_clusters`).
     * `confirm: true` is required; pass the same `idempotencyKey` when retrying. Follow `operation_id` with `operation`.
     */
    rotatePassword(uuid: string, opts: { confirm: boolean; idempotencyKey?: string }): Promise<ManagedDatabasePasswordReset> {
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true }: the password of the database is changed.', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/rotate-password`, { confirm: true }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** The extra users of a database (not the main login): name, role, status. `limit` is how many a database may have; `roles` are the values `createUser` accepts. */
    users(uuid: string): Promise<ManagedDatabaseUsers> {
        return this.http.get(`/managed-databases/${enc(uuid)}/users`);
    }
    /**
     * Add an extra login with its own password and a role: `read_only` (read everything, change nothing), `read_write` (read and
     * change data, not the structure) or `admin` (everything in this database, no superuser). The name is 3 to 32 characters:
     * lowercase letters, digits and underscores, starting with a letter. The generated password is in `user.password` of the
     * answer ONLY and is never shown again (reset it with `rotateUserPassword`). Pass the same `idempotencyKey` when retrying:
     * the same key returns the same password. Follow `operation_id` with `operation`; the user works once `users` lists it as `ready`.
     * Refusals carry `code`: invalid_user_name, invalid_user_role, reserved_user_name (422), user_exists, user_limit, busy (409), not_available_yet (503).
     */
    createUser(uuid: string, user: { name: string; role: ManagedDatabaseUserRole }, opts: { idempotencyKey?: string } = {}): Promise<ManagedDatabaseUserSecret> {
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/users`, { name: user.name, role: user.role }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** Delete an extra user: its connections are closed and it can no longer log in. Follow `operation_id` with `operation`. Refusal codes: user_not_found (404), busy (409). */
    deleteUser(uuid: string, name: string, opts: { idempotencyKey?: string } = {}): Promise<{ message: string; operation_id: string }> {
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.delete(`/managed-databases/${enc(uuid)}/users/${enc(name)}`, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * Give an extra user a new password. The new password is in `user.password` of the answer ONLY and is never shown again; the
     * old one stops working. `confirm: true` is required; pass the same `idempotencyKey` when retrying. Follow `operation_id` with `operation`.
     */
    rotateUserPassword(uuid: string, name: string, opts: { confirm: boolean; idempotencyKey?: string }): Promise<ManagedDatabaseUserSecret> {
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true }: the password of this user is changed and the old one stops working.', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/users/${enc(name)}/rotate-password`, { confirm: true }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * Restart the database engine on the same data: a short outage (about half a minute to a few minutes), the status shows `ready`
     * again when it is back. A high-availability database is refused (409 `not_available_for_clusters`). `confirm: true` is
     * required; pass the same `idempotencyKey` when retrying. Follow `operation_id` with `operation`.
     */
    restart(uuid: string, opts: { confirm: boolean; idempotencyKey?: string }): Promise<{ message: string; operation_id: string }> {
        if (opts.confirm !== true) throw new HostwolfAppsError(0, 'Pass { confirm: true }: the database is unavailable for a short while.', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/restart`, { confirm: true }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /**
     * The trusted sources of a database (its IP allowlist): the addresses that may connect, whether this team's own servers
     * may, and how far the servers that expose the database enforce the list (`status`). `open` is true when nothing is
     * restricted: anyone with the password may connect.
     */
    trustedSources(uuid: string): Promise<ManagedDatabaseTrustedSources> {
        return this.http.get(`/managed-databases/${enc(uuid)}/trusted-sources`);
    }
    /**
     * Replaces the trusted sources: from then on only these addresses (and with `allowTeamServers` this team's own servers)
     * reach the database; everything else is refused before the password is asked. The servers get the list within a minute:
     * read `trustedSources` until `status` is `applied`. An empty `sources` with `allowTeamServers` false opens the database
     * again. The API refuses a list that would lock the caller out (422 `would_lock_out_caller`, `body.excludes_caller`;
     * nothing was changed) unless `confirmLockout` is true.
     */
    setTrustedSources(uuid: string, input: SetTrustedSourcesInput): Promise<ManagedDatabaseTrustedSources> {
        if (!Array.isArray(input?.sources) || input.sources.some((s) => typeof s !== 'string' || !s.trim())) {
            throw new HostwolfAppsError(0, 'Pass sources: an array of IP addresses or CIDR ranges (empty to open the database again).', { code: 'invalid_sources' });
        }
        const body = {
            sources: input.sources,
            allow_team_servers: input.allowTeamServers === true,
            ...(input.callerIp ? { caller_ip: input.callerIp } : {}),
            ...(input.confirmLockout === true ? { confirm_lockout: true } : {}),
        };
        return this.http.put(`/managed-databases/${enc(uuid)}/trusted-sources`, body, { idempotent: true });
    }

    /**
     * What the database used over a range: CPU (its share of the CPU it bought, %), memory, disk, connections and
     * queries per second, one point every 5 minutes (every 34 minutes over `7d`), with the chart ceilings in `limits`.
     * `range` is '24h' without it; anything else is refused with 422 `validation_failed`. `state` is 'empty' until the
     * first measurement (a new database gets it within about 5 minutes).
     */
    metrics(uuid: string, opts: { range?: ManagedDatabaseMetricsRange } = {}): Promise<ManagedDatabaseMetrics> {
        return this.http.get(`/managed-databases/${enc(uuid)}/metrics`, { query: opts.range ? { range: opts.range } : {} });
    }
    /**
     * The statements that took longest (the 50 with the most total time, slower than `threshold_ms`): normalised text
     * only, never a value. `state` is 'on', or 'needs_enable' for a database made before tracking existed (then
     * `restart_required` and `restart_seconds`, the measured downtime of the restart `enableSlowQueryTracking` needs),
     * 'unsupported' or 'unavailable' (the engine could not be asked: retry).
     */
    slowQueries(uuid: string): Promise<ManagedDatabaseSlowQueries> {
        return this.http.get(`/managed-databases/${enc(uuid)}/slow-queries`);
    }
    /**
     * From how many milliseconds a statement counts as slow (`thresholdMs` from 10 to 60000; anything else is refused
     * with 422 `validation_failed`). Takes effect without a restart.
     */
    setSlowQuerySettings(uuid: string, opts: { threshold_ms: number }): Promise<ManagedDatabaseSlowQuerySettings> {
        return this.http.put(`/managed-databases/${enc(uuid)}/slow-query-settings`, { threshold_ms: opts.threshold_ms });
    }
    /**
     * Turn on slow query tracking for a database made before it existed (new databases have it on). The engine
     * restarts once: a short interruption, usually under a minute (`slowQueries` has the measured time in
     * `restart_seconds`). `confirmRestart: true` is required; nothing is sent without it. The answer is the
     * operation to follow with `operation` (kind `slowquery`), or `state: 'on'` with `operation: null` when tracking was
     * already on and nothing was restarted. Refused with 409 `slow_query_unsupported` (a high-availability cluster).
     * Pass the same `idempotencyKey` when retrying.
     */
    enableSlowQueryTracking(uuid: string, opts: { confirmRestart?: boolean; idempotencyKey?: string } = {}): Promise<ManagedDatabaseOperation | ManagedDatabaseSlowQueryTrackingEnabled> {
        if (opts.confirmRestart !== true) throw new HostwolfAppsError(0, 'Pass { confirmRestart: true }: the database restarts once to turn on slow query tracking (a short interruption, usually under a minute).', { code: 'confirm_required' });
        const key = opts.idempotencyKey ?? randomUUID();
        return this.http.post(`/managed-databases/${enc(uuid)}/slow-query-tracking/enable`, { confirm_restart: true }, { headers: { 'Idempotency-Key': key }, idempotent: true });
    }
    /** A move, restore or backup operation: status, step, error code. */
    operation(id: string): Promise<ManagedDatabaseOperation> {
        return this.http.get(`/managed-databases/operations/${enc(id)}`);
    }
    /**
     * Delete the database. A final encrypted copy is kept for 7 days, so it can still be restored.
     * A database that ordered its own database server leaves that server running and billed: the answer then has
     * `server` ({ uuid, monthly_price, keeps_running: true }). `deleteServer: true` deletes the server with its last database
     * in the same call (refused with 422 when the database did not order its server or other databases still run on it).
     */
    delete(uuid: string, opts: { deleteServer?: boolean } = {}): Promise<Message> {
        return this.http.delete(`/managed-databases/${enc(uuid)}`, opts.deleteServer ? { body: { delete_server: true } } : undefined);
    }
}

// ---- Misc ---------------------------------------------------------------------------------

export class SystemResource extends Resource {
    /** API version string, e.g. "4.4.1". */
    version(): Promise<string> {
        return this.http.get('/version');
    }
}

// File storage mutations share a generated key across transport retries.
type StorageMutationOptions = { idempotencyKey?: string };
const storageMutation = (opts: StorageMutationOptions = {}) => { const key = opts.idempotencyKey ?? newKey(); return { headers: key ? { 'Idempotency-Key': key } : undefined, idempotent: !!key }; };
export class StorageKeysResource extends Resource {
 rotate(id: string, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageKeySecret> { return this.http.post(`/hostwolf/storage/keys/${enc(id)}/rotate`, {}, storageMutation(opts)); }
 delete(id: string, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageKey> { return this.http.delete(`/hostwolf/storage/keys/${enc(id)}`, storageMutation(opts)); }
}
export class StorageBucketKeysResource extends Resource {
 async list(id: string): Promise<import('./types.js').StorageKey[]> { return dataOf(await this.http.get(`/hostwolf/storage/buckets/${enc(id)}/keys`)); }
 create(id: string, input: { name: string; permission?: 'read-write' | 'read-only' }, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageKeySecret> { return this.http.post(`/hostwolf/storage/buckets/${enc(id)}/keys`, input, storageMutation(opts)); }
}
export class StorageBucketsResource extends Resource {
 readonly keys = new StorageBucketKeysResource(this.http);
 async list(): Promise<import('./types.js').StorageBucket[]> { return dataOf(await this.http.get('/hostwolf/storage/buckets')); }
 get(id: string): Promise<import('./types.js').StorageBucket> { return this.http.get(`/hostwolf/storage/buckets/${enc(id)}`); }
 create(input: import('./types.js').CreateStorageBucketInput, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageBucket> { return this.http.post('/hostwolf/storage/buckets', input, storageMutation(opts)); }
 update(id: string, input: import('./types.js').UpdateStorageBucketInput, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageBucket> { return this.http.patch(`/hostwolf/storage/buckets/${enc(id)}`, input, storageMutation(opts)); }
 delete(id: string, opts: ConfirmOptions & StorageMutationOptions = {}): Promise<import('./types.js').StorageBucket> { needConfirm(opts, `delete bucket ${id} and its files`); return this.http.delete(`/hostwolf/storage/buckets/${enc(id)}`, { ...storageMutation(opts), body: { confirm: true } }); }
 connect(id: string, input: import('./types.js').StorageConnectInput, opts: StorageMutationOptions = {}): Promise<{ message: string; env_keys: string[]; endpoint_scope?: 'private' | 'public'; note?: string }> { return this.http.post(`/hostwolf/storage/buckets/${enc(id)}/connect`, input, storageMutation(opts)); }
 async restorePoints(id: string): Promise<import('./types.js').StorageRestorePoint[]> { return dataOf(await this.http.get(`/hostwolf/storage/buckets/${enc(id)}/restore-points`)); }
 backup(id: string, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageOperation> { return this.http.post(`/hostwolf/storage/buckets/${enc(id)}/backups`, {}, storageMutation(opts)); }
 restore(id: string, input: import('./types.js').StorageRestoreInput, opts: ConfirmOptions & StorageMutationOptions = {}): Promise<{ operation: import('./types.js').StorageOperation; bucket: import('./types.js').StorageBucket }> {
 if (input.target === 'new' && !input.name?.trim()) throw new Error('name is required for a new bucket');
 const body = { ...input, confirm: opts.confirm ?? input.confirm };
 if (input.target === 'same') needConfirm(body, `replace files in bucket ${id}`);
 return this.http.post(`/hostwolf/storage/buckets/${enc(id)}/restore`, body, storageMutation(opts));
 }
 /** Move a Small/Big bucket to the other tier: name, keys and address stay the same, reads continue and writes wait briefly at the switch, billing changes from the request. `toTier: 'small'` also needs `sizeGb` (the size to pay for; the files must fit). Answers with the bucket and its `resize` in `phase: 'copy'` — poll `resizeStatus` until `soak` or `done`; for 6 hours after the switch `resizeUndo` can move it back. */
 resize(id: string, input: { toTier: 'small' | 'big'; sizeGb?: number }, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageBucket> {
 if (input.toTier !== 'small' && input.toTier !== 'big') throw new Error("toTier must be 'small' or 'big'.");
 if (input.toTier === 'small' && (!Number.isInteger(input.sizeGb) || (input.sizeGb ?? 0) < 1 || (input.sizeGb ?? 0) > 1000)) throw new Error('Moving to Small needs sizeGb, a whole number of GB from 1 to 1000.');
 if (input.toTier === 'big' && input.sizeGb !== undefined) throw new Error('sizeGb is only for toTier small; a Big bucket has 1 TB included.');
 return this.http.post(`/hostwolf/storage/buckets/${enc(id)}/resize`, { to_tier: input.toTier, ...(input.sizeGb !== undefined ? { size_gb: input.sizeGb } : {}) }, storageMutation(opts));
 }
 /** The bucket's tier and its latest resize (null when it never moved): `phase`, bytes copied, whether it can still be undone and, when it failed, `error_code` (nothing changed). */
 resizeStatus(id: string): Promise<import('./types.js').StorageResizeState> { return this.http.get(`/hostwolf/storage/buckets/${enc(id)}/resize`); }
 /** Move the bucket back to the tier it had before, with the same name and keys. Only during the 6 hours after a switch (`can_rollback`); later the API answers `not_rollbackable`. Going back into Big is billed again from the request. */
 resizeUndo(id: string, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageBucket> { return this.http.post(`/hostwolf/storage/buckets/${enc(id)}/resize/undo`, {}, storageMutation(opts)); }
 /** Change the size a Small bucket is billed for (1 to 1000 GB; writes stop at that size). Needs `confirm: true` — without it nothing is sent (the price is on the pricing page, File storage). On the wire it is the same call as `update({ quota_gb })`. */
 setSize(id: string, input: { sizeGb: number; confirm?: boolean }, opts: StorageMutationOptions = {}): Promise<import('./types.js').StorageBucket> {
 if (!Number.isInteger(input.sizeGb) || input.sizeGb < 1 || input.sizeGb > 1000) throw new Error('sizeGb must be a whole number of GB from 1 to 1000.');
 needConfirm(input, `change the size paid for on bucket ${id} to ${input.sizeGb} GB`);
 return this.http.patch(`/hostwolf/storage/buckets/${enc(id)}`, { quota_gb: input.sizeGb }, storageMutation(opts));
 }
}
export class FileStorageResource extends Resource {
 readonly buckets = new StorageBucketsResource(this.http);
 readonly keys = new StorageKeysResource(this.http);
 get(): Promise<import('./types.js').FileStorageCatalog> { return this.http.get('/hostwolf/storage'); }
 /** This month's Small/Big usage per bucket and in total: stored size, downloads and the month-to-date estimate (the invoice is the authority and can differ). Cached a minute server-side. */
 usage(): Promise<import('./types.js').StorageUsage> { return this.http.get('/hostwolf/storage/usage'); }
 readonly connect = this.buckets.connect.bind(this.buckets);
 readonly restorePoints = this.buckets.restorePoints.bind(this.buckets);
 readonly backup = this.buckets.backup.bind(this.buckets);
 readonly restore = this.buckets.restore.bind(this.buckets);
 readonly resize = this.buckets.resize.bind(this.buckets);
 readonly resizeStatus = this.buckets.resizeStatus.bind(this.buckets);
 readonly resizeUndo = this.buckets.resizeUndo.bind(this.buckets);
 readonly setSize = this.buckets.setSize.bind(this.buckets);
}

/** One-off runs require deploy permission. A string uses the image shell; an array executes argv directly. */
export class RunsResource extends Resource {
    create(applicationUuid: string, command: string | string[], opts: { timeout?: number } = {}): Promise<CommandRun> {
        return this.http.post(`/applications/${enc(applicationUuid)}/runs`, { command, ...opts });
    }
    list(applicationUuid: string): Promise<{ data: Omit<CommandRun, 'output'>[] }> {
        return this.http.get(`/applications/${enc(applicationUuid)}/runs`);
    }
    get(applicationUuid: string, runUuid: string): Promise<CommandRun> {
        return this.http.get(`/applications/${enc(applicationUuid)}/runs/${enc(runUuid)}`);
    }
    async runAndWait(applicationUuid: string, command: string | string[], opts: {
        timeout?: number; intervalMs?: number; signal?: AbortSignal; onOutput?: (output: string, run: CommandRun) => void;
    } = {}): Promise<CommandRun> {
        const queued = await this.create(applicationUuid, command, { timeout: opts.timeout });
        const deadline = Date.now() + ((opts.timeout ?? 900) + 120) * 1000;
        for (;;) {
            if (opts.signal?.aborted) throw new HostwolfAppsError(0, 'Wait aborted', { code: 'aborted' });
            const run = await this.get(applicationUuid, queued.uuid);
            opts.onOutput?.(run.output, run);
            if (run.status !== 'queued' && run.status !== 'running') return run;
            if (Date.now() > deadline) throw new HostwolfAppsError(0, `Run ${queued.uuid} has not finished yet.`, { code: 'timeout', body: run });
            await new Promise((resolve) => setTimeout(resolve, opts.intervalMs ?? 2000));
        }
    }
}

// ---- Slices -------------------------------------------------------------------------

const sliceMutation = (opts: SliceMutationOptions = {}) => ({ headers: { 'Idempotency-Key': idempotencyKey(opts.idempotencyKey) }, idempotent: true });
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * POST that can be answered `starting` (503, `retry_after_s`) while a machine is bought for it (slice create, build, image import).
 * The same request is repeated with ONE idempotency key (made here when not given, so every attempt carries it and a retry can never
 * start a second slice, build or import) until `opts.waitMs` (default 10 minutes) has passed; then the `starting` error is thrown.
 * Any other error, including a 503 that is not `starting`, is thrown at once.
 */
async function postWhileStarting<T>(http: HttpClient, path: string, body: unknown, opts: SliceStartingOptions): Promise<T> {
    const key = idempotencyKey(opts.idempotencyKey);
    const deadline = Date.now() + (opts.waitMs ?? 600_000);
    for (;;) {
        try {
            return await http.post<T>(path, body, { headers: { 'Idempotency-Key': key }, idempotent: true });
        } catch (e) {
            if (!(e instanceof HostwolfAppsError) || e.code !== 'starting') throw e;
            const wait = Math.max(2, Number((e.body as any)?.retry_after_s ?? e.retryAfter ?? 5)) * 1000;
            if (Date.now() + wait > deadline) throw e;
            await sleepMs(wait);
        }
    }
}

/** Persistent volumes for slices: billed per GiB-month by the hour until deleted, independent of any slice. */
function sliceVolume(v: SliceVolume): SliceVolume {
    return { ...v, fastWrites: v.fast_writes, fastWritesPending: v.fast_writes_pending, fastWritesNote: v.fast_writes_note };
}
export class SliceVolumesResource extends Resource {
    async list(): Promise<SliceVolume[]> { return (dataOf(await this.http.get('/hostwolf/slice-volumes')) as SliceVolume[]).map(sliceVolume); }
    async get(id: string): Promise<SliceVolume> { return sliceVolume(await this.http.get(`/hostwolf/slice-volumes/${enc(id)}`)); }
    /** Needs `confirm: true`; without it nothing is sent. The price of a size is `size_gb x` the per-GiB-month rate on the pricing page. Files written in the last few seconds can be lost if the server crashes; best for build caches and dependencies. */
    create(input: CreateSliceVolumeInput, opts: SliceMutationOptions = {}): Promise<SliceVolume> {
        if (!Number.isInteger(input.size_gb) || input.size_gb < 1 || input.size_gb > 500) throw new Error('size_gb must be a whole number of GB from 1 to 500.');
        needConfirm(opts, `create a ${input.size_gb} GB slice volume and start billing it`);
        const { fastWrites, ...body } = input;
        return this.http.post<SliceVolume>('/hostwolf/slice-volumes', { ...body, ...(fastWrites !== undefined ? { fast_writes: fastWrites } : {}), confirm: true }, sliceMutation(opts)).then(sliceVolume);
    }
    /**
     * Make a volume bigger (1 to 500 GiB), in place and without detaching it; it can only grow. The extra GiB are billed from now, the old
     * size up to now. Needs `confirm: true` (nothing is sent without it). The same size changes nothing (200). A smaller size throws a
     * 409 with `code: 'volume_shrink_refused'` (`body.current_size_gib`, `body.requested_size_gib`); no credit is 402 `payment_required`;
     * the workspace's volume quota is 429 `org_quota`. Nothing is changed by a refusal.
     */
    grow(id: string, sizeGib: number, opts: SliceMutationOptions & { expectedMonthlyPrice?: number; maxPriceMonthly?: number } = {}): Promise<SliceVolume> {
        if (!Number.isInteger(sizeGib) || sizeGib < 1 || sizeGib > 500) throw new Error('sizeGib must be a whole number of GiB from 1 to 500.');
        needConfirm(opts, `grow slice volume ${id} to ${sizeGib} GB and bill the extra space`);
        return this.http.patch<SliceVolume>(`/hostwolf/slice-volumes/${enc(id)}`, { size_gib: sizeGib, ...(opts.expectedMonthlyPrice !== undefined ? { expected_monthly_price: opts.expectedMonthlyPrice } : {}), ...(opts.maxPriceMonthly !== undefined ? { max_price_monthly: opts.maxPriceMonthly } : {}) }, sliceMutation(opts)).then(sliceVolume);
    }
    /**
     * What growing the volume would cost, without changing anything: sends `confirm: false` and returns the quote of the extra GiB
     * (`size_gb`, `monthly_price`, `hourly_price`, `currency`). Show it, then call `grow` with `confirm: true`.
     */
    async growQuote(id: string, sizeGib: number): Promise<SliceVolumeGrowQuote> {
        if (!Number.isInteger(sizeGib) || sizeGib < 1 || sizeGib > 500) throw new Error('sizeGib must be a whole number of GiB from 1 to 500.');
        try {
            await this.http.patch<SliceVolume>(`/hostwolf/slice-volumes/${enc(id)}`, { size_gib: sizeGib, confirm: false }, sliceMutation());
        } catch (e) {
            if (e instanceof HostwolfAppsError && e.isConfirmRequired && e.quote) return { ...(e.quote as object), message: e.message } as SliceVolumeGrowQuote;
            throw e;
        }
        throw new HostwolfAppsError(0, 'The API did not answer with a quote; the volume was not changed.', { code: 'no_quote' });
    }
    /** Change volume size or fast writes. Files written in the last few seconds can be lost if the server crashes; best for build caches and dependencies. Changes on an attached volume apply at the next start. */
    async update(id: string, input: { sizeGib?: number; fastWrites?: boolean }, opts: SliceMutationOptions = {}): Promise<SliceVolume> {
        if (input.sizeGib === undefined && input.fastWrites === undefined) throw new Error('Provide sizeGib or fastWrites.');
        if (input.sizeGib !== undefined && (!Number.isInteger(input.sizeGib) || input.sizeGib < 1 || input.sizeGib > 500)) throw new Error('sizeGib must be a whole number of GiB from 1 to 500.');
        if (input.sizeGib !== undefined) needConfirm(opts, `grow slice volume ${id} and bill the extra space`);
        return sliceVolume(await this.http.patch(`/hostwolf/slice-volumes/${enc(id)}`, { ...(input.sizeGib !== undefined ? { size_gib: input.sizeGib } : {}), ...(input.fastWrites !== undefined ? { fast_writes: input.fastWrites } : {}) }, sliceMutation(opts)));
    }
    /** Refused while the volume is attached to a slice. Billing stops at the delete. */
    delete(id: string, opts: SliceMutationOptions = {}): Promise<SliceVolume> {
        needConfirm(opts, `delete slice volume ${id} and its data`);
        return this.http.delete<SliceVolume>(`/hostwolf/slice-volumes/${enc(id)}`, sliceMutation(opts)).then(sliceVolume);
    }
}

const sliceQuery = (q: ListSlicesQuery): Record<string, string | number | boolean | undefined> => {
    const { labels, ...rest } = q;
    const out: Record<string, string | number | boolean | undefined> = { ...rest };
    for (const [k, v] of Object.entries(labels ?? {})) out[`labels[${k}]`] = v;
    return out;
};

/** The team's workspaces: what each one holds, and deleting an empty one. */
export class SliceWorkspacesResource extends Resource {
    /** One page of workspaces by name (`limit` 1 to 500, default 100); read on with `next_cursor` as `cursor`. `default` always leads the first page. */
    list(query: { cursor?: string; limit?: number } = {}): Promise<SliceWorkspacePage> { return this.http.get('/hostwolf/slices/workspaces', { query }); }
    /** Every workspace, page by page. */
    async all(): Promise<SliceWorkspace[]> {
        const out: SliceWorkspace[] = [];
        let cursor: string | undefined;
        do {
            const page = await this.list({ cursor, limit: 500 });
            out.push(...page.data);
            cursor = page.next_cursor ?? undefined;
        } while (cursor);
        return out;
    }
    /**
     * Deletes an EMPTY workspace. 409 `workspace_not_empty` (`body.slices`, `body.volumes`, `body.images`, `body.builds`) while it holds anything: nothing is deleted for you;
     * 409 `workspace_default` for `default`; 409 `workspace_paused` while it is paused; 404 once it is gone. Needs `confirm: true`.
     */
    delete(workspace: string, opts: SliceMutationOptions = {}): Promise<{ workspace: string; deleted: boolean }> {
        needConfirm(opts, `delete the workspace ${workspace}`);
        return this.http.delete(`/hostwolf/slices/workspaces/${enc(workspace)}`, sliceMutation(opts));
    }
}

/**
 * Slices: small container machines billed by the hour until deleted. A slice starts from one of `images()` at one of `sizes()`;
 * commands, files, logs and streams work on it while it is `running`. Work is split into workspaces (default `default`).
 */
export class SlicesResource extends Resource {
    readonly volumes = new SliceVolumesResource(this.http);
    readonly workspaces = new SliceWorkspacesResource(this.http);

    /** The sizes, each with the team minimum (`team_minimum_monthly`, `team_minimum_hourly`). */
    async sizes(): Promise<SliceSizeInfo[]> { return (await this.pricing()).sizes; }
    /** The sizes and the team minimum: while your team has any slice running it pays at least `team_minimum_monthly` a month (prorated by the hour); more slices share it. */
    async pricing(): Promise<SlicePricing> {
        const r: any = await this.http.get('/hostwolf/slices/sizes');
        const min = { team_minimum_monthly: r?.team_minimum_monthly, team_minimum_hourly: r?.team_minimum_hourly };
        const sizes = dataOf<SliceSizeInfo>(r).map((s) => (min.team_minimum_monthly === undefined ? s : { ...s, ...min }));
        return { sizes, team_minimum_monthly: min.team_minimum_monthly, team_minimum_hourly: min.team_minimum_hourly, from_monthly: r?.from_monthly, pricing_note: r?.pricing_note,
            build_minute_price: r?.build_minute_price, image_gib_month_price: r?.image_gib_month_price };
    }
    /** The catalog images and your own (`kind` `own`); `workspace` limits your own to one workspace. */
    async images(query: { workspace?: string } = {}): Promise<SliceImage[]> { return dataOf(await this.http.get('/hostwolf/slices/images', { query })); }
    /** The images and your image storage (`summary`: `quota_bytes` and `used_bytes`, the numbers the `image_quota` refusal reports; `workspaces` per workspace). */
    async imageList(query: { workspace?: string } = {}): Promise<SliceImageList> {
        const body = await this.http.get<{ data?: SliceImage[]; summary?: SliceImageStorage | null; workspaces?: Record<string, SliceImageStorage> }>('/hostwolf/slices/images', { query });
        return { images: body?.data ?? [], summary: body?.summary ?? null, workspaces: body?.workspaces ?? {} };
    }

    /** One page of slices of a workspace (`default` unless `workspace` is given). Page on with `next_cursor`. */
    async listPage(query: ListSlicesQuery = {}): Promise<SliceListPage> {
        const r = await this.http.get('/hostwolf/slices', { query: sliceQuery(query) });
        return { data: dataOf(r), next_cursor: r?.next_cursor ?? null };
    }
    async list(query: ListSlicesQuery = {}): Promise<Slice[]> { return (await this.listPage(query)).data; }
    /** Every slice that matches, page by page. */
    async *all(query: ListSlicesQuery = {}): AsyncGenerator<Slice> {
        let cursor = query.cursor;
        for (;;) {
            const page = await this.listPage({ ...query, cursor });
            yield* page.data;
            if (!page.next_cursor) return;
            cursor = page.next_cursor;
        }
    }
    /**
     * One slice. A deleted slice is still answered for 35 days: `state` is `deleted` and `ended_at` says when billing stopped (`charged_micros` is its final charge);
     * after that the answer is 404 `not_found`. Treat `deleted` as gone, not as an error.
     */
    get(id: string): Promise<Slice> { return this.http.get(`/hostwolf/slices/${enc(id)}`); }
    /**
     * Start a slice. Needs `confirm: true` (without it nothing is sent: read the price from `sizes()` first). While a machine is
     * being made ready the API answers `starting`; this call repeats the same request (same idempotency key) until `waitMs`
     * (default 10 minutes) has passed, then throws the `starting` error (code `starting`, `retryAfter`): it is not a failure,
     * call again with the same `idempotencyKey`.
     */
    async create(input: CreateSliceInput, opts: SliceCreateOptions = {}): Promise<Slice> {
        needConfirm(opts, `start a ${input.size} slice and start billing it by the hour`);
        return postWhileStarting(this.http, '/hostwolf/slices', { ...input, confirm: true }, opts);
    }
    /**
     * Restart a slice with a fresh disk: its disk is wiped (files and installs on the slice's own disk are lost), persistent volumes
     * are kept and attached again. Pass the same `idempotencyKey` when retrying. A fast writes change on an attached volume
     * applies with this restart. The MCP tool and the CLI ask for `confirm` before they call this.
     */
    restart(id: string, opts: { idempotencyKey?: string } = {}): Promise<Slice> {
        return this.http.post(`/hostwolf/slices/${enc(id)}/restart`, undefined, sliceMutation(opts));
    }
    /** Deletes the slice and wipes its disk; billing stops at `ended_at`. Volumes stay. Needs `confirm: true`. */
    delete(id: string, opts: SliceMutationOptions = {}): Promise<Slice> {
        needConfirm(opts, `delete slice ${id} and wipe its disk`);
        return this.http.delete(`/hostwolf/slices/${enc(id)}`, sliceMutation(opts));
    }

    // ---- commands
    /**
     * Run a command. With `wait` true (the default) the answer holds up to about 30 seconds: a finished command comes back
     * `exited` with its output, a longer one `running` (poll `getExec`, or use `run`). The command is not run through a shell.
     */
    exec(id: string, input: SliceExecInput, opts: SliceMutationOptions = {}): Promise<SliceExec> { return this.http.post(`/hostwolf/slices/${enc(id)}/exec`, input, sliceMutation(opts)); }
    /** Start a command without waiting (`wait: false`): the answer is `running` with the id to follow. */
    startExec(id: string, input: Omit<SliceExecInput, 'wait'>, opts: SliceMutationOptions = {}): Promise<SliceExec> { return this.http.post(`/hostwolf/slices/${enc(id)}/execs`, { ...input, wait: false }, sliceMutation(opts)); }
    /** The command's state and, once it ended, its output. `waitMs` (at most 30000) holds the answer until it ends. */
    getExec(execId: string, query: { waitMs?: number } = {}): Promise<SliceExec> { return this.http.get(`/hostwolf/slices/execs/${enc(execId)}`, { query: { wait_ms: query.waitMs } }); }
    /** Output as it is produced: entries after `since` (the `next_seq` of the last page). */
    execOutput(execId: string, query: { since?: number } = {}): Promise<SliceLogPage> { return this.http.get(`/hostwolf/slices/execs/${enc(execId)}/output`, { query }); }
    /** Send TERM, KILL, INT or HUP to a running command. */
    signalExec(execId: string, signal: SliceSignal, opts: SliceMutationOptions = {}): Promise<{ id: string; signal: SliceSignal }> { return this.http.post(`/hostwolf/slices/execs/${enc(execId)}/signal`, { signal }, sliceMutation(opts)); }
    /** Poll a command until it has ended (default for up to an hour); throws when `timeoutMs` passes first. */
    async waitExec(execId: string, opts: { timeoutMs?: number } = {}): Promise<SliceExec> {
        const deadline = Date.now() + (opts.timeoutMs ?? 3_600_000);
        for (;;) {
            const e = await patient(() => this.getExec(execId, { waitMs: 25_000 }));
            if (e.state !== 'running') return e;
            if (Date.now() > deadline) throw new Error(`The command ${execId} is still running.`);
            await sleepMs(1000);
        }
    }
    /** `exec` and wait until the command has ended, however long it takes (up to its `timeout_s`). */
    async run(id: string, input: SliceExecInput, opts: SliceMutationOptions & { timeoutMs?: number } = {}): Promise<SliceExec> {
        const first = await this.exec(id, input, opts);
        return first.state === 'running' ? this.waitExec(first.id, { timeoutMs: opts.timeoutMs ?? ((input.timeout_s ?? 3600) + 60) * 1000 }) : first;
    }

    // ---- logs and streams
    /** Structured pages of the slice's log after `since`: read on with `next_seq` until `eof`. */
    logs(id: string, query: { since?: number } = {}): Promise<SliceLogPage> { return this.http.get(`/hostwolf/slices/${enc(id)}/logs`, { query }); }
    /** The whole log as plain text. */
    async logsText(id: string): Promise<string> { return new TextDecoder().decode(await this.http.get<Uint8Array>(`/hostwolf/slices/${enc(id)}/logs`, { query: { format: 'text' }, bytes: true })); }
    /** Follow the log (or a command's output) page by page until it ends. Stop early with `signal`. */
    async *follow(source: { slice: string } | { exec: string } | { build: string }, opts: { since?: number; intervalMs?: number; signal?: AbortSignal } = {}): AsyncGenerator<SliceLogEntry> {
        let since = opts.since ?? 0;
        while (!opts.signal?.aborted) {
            const page = 'slice' in source ? await this.logs(source.slice, { since }) : 'exec' in source ? await this.execOutput(source.exec, { since }) : await this.buildLogs(source.build, { since });
            yield* page.entries;
            const more = page.next_seq !== undefined && page.next_seq !== since && page.entries.length >= 500; // a full page: the next one is waiting
            since = page.next_seq ?? since;
            if (page.eof) return;
            if (more) continue;
            await new Promise<void>((done) => {
                const stop = () => { clearTimeout(timer); done(); };
                const timer = setTimeout(() => { opts.signal?.removeEventListener('abort', stop); done(); }, opts.intervalMs ?? 2000);
                opts.signal?.addEventListener('abort', stop, { once: true });
            });
        }
    }
    /** A ticket for a live WebSocket stream of the slice's commands (`purpose` `exec`, default), of one command (`exec:<id>`) or of its log (`logs`). Open `url` right away. */
    ticket(id: string, purpose: 'exec' | 'logs' | `exec:${string}` = 'exec', opts: SliceMutationOptions = {}): Promise<SliceTicket> { return this.http.post(`/hostwolf/slices/${enc(id)}/tickets`, { purpose }, sliceMutation(opts)); }
    /** New tokens for the published ports (all, or only `port`); the old ones stop working at once. Needs `confirm: true`. */
    rotateRouteTokens(id: string, input: { port?: number } = {}, opts: SliceMutationOptions = {}): Promise<{ endpoints: SliceEndpoint[] }> {
        needConfirm(opts, `rotate the route tokens of ${id} (the old ones stop working at once)`);
        return this.http.post(`/hostwolf/slices/${enc(id)}/route-tokens/rotate`, input, sliceMutation(opts));
    }

    // ---- files
    /** Read one file's bytes. */
    getFile(id: string, path: string): Promise<Uint8Array> { return this.http.get(`/hostwolf/slices/${enc(id)}/files`, { query: { path }, bytes: true, timeoutMs: FILE_TIMEOUT_MS }); }
    /** Create or replace one file (up to 64 MiB); `mode` is octal such as `0644`. */
    putFile(id: string, path: string, content: string | Uint8Array, opts: SliceMutationOptions & { mode?: string } = {}): Promise<{ path: string; size: number }> {
        return this.http.put(`/hostwolf/slices/${enc(id)}/files`, undefined, { ...sliceMutation(opts), query: { path, mode: opts.mode }, rawBody: content, contentType: 'application/octet-stream', timeoutMs: FILE_TIMEOUT_MS });
    }
    /** The files of a directory (default `/workspace`). */
    async listFiles(id: string, path?: string, opts: { recursive?: boolean } = {}): Promise<SliceFileEntry[]> {
        const r = await this.http.get(`/hostwolf/slices/${enc(id)}/files/list`, { query: { path, recursive: opts.recursive } });
        return Array.isArray(r) ? r : (r?.entries ?? r?.files ?? r?.data ?? []);
    }
    /** Download each HTTPS `url` to its `path` (checked against `sha256` when given): up to 1000 items; every item answers on its own. */
    importFiles(id: string, items: { path: string; url: string; sha256?: string }[], opts: SliceMutationOptions = {}): Promise<SliceImportResult> {
        return this.http.post(`/hostwolf/slices/${enc(id)}/files/import`, { items }, sliceMutation(opts));
    }
    /** Upload each `path` to its presigned HTTPS `put_url` (made with your own storage key): up to 1000 items. */
    exportFiles(id: string, items: { path: string; put_url: string }[], opts: SliceMutationOptions = {}): Promise<SliceExportResult> {
        return this.http.post(`/hostwolf/slices/${enc(id)}/files/export`, { items }, sliceMutation(opts));
    }

    // ---- your own images and builds
    /**
     * Import an image of your own by digest (`registry/repo@sha256:...`, or a tag that is resolved to its digest). Answers `importing`
     * (poll `getImage`) or `ready` when you already have it. While the build pool buys its first worker the API answers `starting`: the same request (same
     * idempotency key) is repeated for up to `waitMs` (default 10 minutes), then the `starting` error is thrown. Stored images are billed per GiB-month. Needs `confirm: true`.
     * An image can be at most 10 GiB: a bigger one is refused before anything is copied (413 `too_large`, with `image_bytes` and `limit_bytes`). If the image service fails during the copy the image ends `failed` with `registry_unavailable` or `import_busy`: nothing is charged, import it again.
     * Refusals at the call: `invalid_source` (422, field `source`: the registry is not allowed, the image does not exist or is private, or the tag does not exist; do not retry it unchanged), `source_unreachable` (503, `retryAfter`: the source registry did not answer or is rate-limiting; retry later), `import_busy` (503: our own import queue is busy), `too_large` (413), `image_quota` (409).
     */
    importImage(input: ImportSliceImageInput, opts: SliceStartingOptions = {}): Promise<SliceImageRecord> {
        needConfirm(opts, 'import and store the image (stored images are billed per GiB-month)');
        return postWhileStarting(this.http, '/hostwolf/slices/images', input, opts);
    }
    getImage(id: string): Promise<SliceImageRecord> { return this.http.get(`/hostwolf/slices/images/${enc(id)}`); }
    /** Deletes an image of your own; storage billing stops. Refused (409) while slices still use it. */
    async deleteImage(id: string, opts: SliceMutationOptions = {}): Promise<void> {
        needConfirm(opts, `delete the image ${id}`);
        await this.http.delete(`/hostwolf/slices/images/${enc(id)}`, sliceMutation(opts));
    }
    /** Build an image from a Dockerfile in `context.url` (an HTTPS archive) or `context.git`. Billed per second. Needs `confirm: true`. While the build pool buys its first worker the API answers `starting`: the same request
     * (same idempotency key) is repeated for up to `waitMs` (default 10 minutes), then the `starting` error (code `starting`, `retryAfter`) is thrown. */
    startBuild(input: StartSliceBuildInput, opts: SliceStartingOptions = {}): Promise<SliceBuild> {
        needConfirm(opts, 'start the build (builds are billed per second)');
        return postWhileStarting(this.http, '/hostwolf/slices/builds', input, opts);
    }
    getBuild(id: string): Promise<SliceBuild> { return this.http.get(`/hostwolf/slices/builds/${enc(id)}`); }
    buildLogs(id: string, query: { since?: number; limit?: number } = {}): Promise<SliceLogPage> { return this.http.get(`/hostwolf/slices/builds/${enc(id)}/logs`, { query }); }
    cancelBuild(id: string, opts: SliceMutationOptions = {}): Promise<SliceBuild> { return this.http.post(`/hostwolf/slices/builds/${enc(id)}/cancel`, undefined, sliceMutation(opts)); }

    // ---- events, usage, limits
    /** Your team's event feed, oldest first, after the cursor `after` (default from the start). Read on with `next_cursor`. */
    events(query: SliceEventsQuery = {}): Promise<SliceEventPage> {
        const { types, ...rest } = query;
        return this.http.get('/hostwolf/slices/events', { query: { ...rest, types: types?.join(',') } });
    }
    /** What your slices used between `from` and `to` (RFC 3339, at most 93 days), per workspace. */
    usageSummary(query: { from: string; to: string }): Promise<SliceUsageSummary> { return this.http.get('/hostwolf/slices/usage/summary', { query }); }
    getLimits(workspace: string): Promise<SliceLimits> { return this.http.get(`/hostwolf/slices/workspaces/${enc(workspace)}/limits`); }
    /** Changes the workspace's limits: a field you leave out keeps its current value (a workspace never set starts from your team's grant); `null` resets a field to your team's default, or clears an optional limit and the spend cap. Values above your team's caps are refused with 422. Needs `confirm: true`. */
    putLimits(workspace: string, limits: SliceLimitsChange, opts: SliceMutationOptions = {}): Promise<SliceLimits> {
        needConfirm(opts, `change the limits of workspace ${workspace}`);
        return this.http.put(`/hostwolf/slices/workspaces/${enc(workspace)}/limits`, limits, sliceMutation(opts));
    }
}

/** Team email event preferences. */
export class NotificationsResource extends Resource {
    getEmail(): Promise<EmailNotificationPreferences> { return this.http.get("/notifications/email"); }
    updateEmail(settings: EmailNotificationPreferences): Promise<EmailNotificationPreferences> { return this.http.patch("/notifications/email", settings); }
}
