// Response and request shapes of the Hostwolf Apps API (https://console.hostwolf.net/api/v1).
// Objects carry more fields than listed here; the listed ones are the stable, documented ones.

/**
 * Account credit of a team that pays from credit (null for teams that pay by card).
 * When `suspended_at` is set, the team's servers were stopped because the credit ran out:
 * their data is kept, nothing is billed while they are stopped, and they are deleted at
 * `delete_at` unless credit is added before then.
 */
export interface AccountCredit {
    balance_usd: number;
    /** Charges the balance could not pay yet; taken from the next credit added. */
    owed_usd: number;
    suspended_at: string | null;
    delete_at: string | null;
}

/** GET /me: who an API token acts as. */
export interface Me {
    user: { id: number; name: string; email: string; email_verified: boolean };
    team: { id: number; name: string; role: 'owner' | 'admin' | 'member' };
    token: { id: number | null; name: string | null; abilities: string[]; expires_at: string | null; last_used_at: string | null };
}

/** The calling token (`GET /token`): what it can do. Never the secret. */
export interface TokenInfo {
    name: string;
    abilities: string[];
    /** True when the token holds only read abilities: every route that changes something answers 403 for it. */
    read_only: boolean;
    team_id: number;
    expires_at: string | null;
}

export interface Team {
    id: number;
    name: string;
    description: string | null;
    personal_team: boolean;
    created_at: string;
    updated_at: string;
    members?: TeamMember[];
    /** Null for teams that pay by card. */
    account_credit?: AccountCredit | null;
    [key: string]: unknown;
}

export interface TeamMember {
    id: number;
    name: string;
    email: string;
    role: TeamRole;
    [key: string]: unknown;
}

export type TeamRole = 'member' | 'admin' | 'owner';
export type TeamMemberRole = TeamRole;

export interface TeamInvitation {
    uuid: string;
    email: string;
    role: TeamRole;
    /** How the invitation was delivered; creating one over the API sends an email. */
    via: string;
    /** Only in the list. */
    created_at?: string;
}

/** An API token of the team. The secret is shown once, when the token is created in the console. */
export interface TeamApiToken {
    id: number;
    name: string;
    abilities: string[] | null;
    last_used_at: string | null;
    expires_at: string | null;
    created_at: string;
}

export interface Project {
    id: number;
    uuid: string;
    name: string;
    description: string | null;
    environments?: Environment[];
    [key: string]: unknown;
}

export interface Environment {
    id: number;
    uuid: string;
    name: string;
    project_id: number;
    description: string | null;
    created_at: string;
    updated_at: string;
    applications?: Application[];
    [key: string]: unknown;
}

export type BuildPack = 'nixpacks' | 'railpack' | 'static' | 'dockerfile' | 'dockercompose' | 'dockerimage';

export interface Application {
    id: number;
    uuid: string;
    name: string;
    description: string | null;
    /** Comma-separated URLs the app is served on. */
    fqdn: string | null;
    /** e.g. `running:healthy`, `exited:unhealthy`, `starting`. */
    status: string;
    build_pack: BuildPack;
    git_repository: string | null;
    git_branch: string | null;
    git_commit_sha: string | null;
    docker_registry_image_name: string | null;
    docker_registry_image_tag: string | null;
    /** Exact sha256 image selected instead of the mutable tag. */
    docker_registry_image_digest?: string | null;
    /** Stable name for same-server connections. */
    network_alias?: string | null;
    ports_exposes: string | null;
    ports_mappings: string | null;
    base_directory: string | null;
    dockerfile_location: string | null;
    health_check_enabled: boolean;
    health_check_path: string | null;
    environment_id: number;
    destination_id: number;
    created_at: string;
    updated_at: string;
    [key: string]: unknown;
}

/** Fields shared by every "create application" call. */
export interface CreateApplicationBase {
    project_uuid: string;
    /** The uuid of one of your app servers (`server_uuid` from `servers.purchased()`, or `servers.list()`). */
    server_uuid: string;
    /** Give the environment by name (e.g. "production") or uuid. */
    environment_name?: string;
    environment_uuid?: string;
    destination_uuid?: string;
    name?: string;
    description?: string;
    /** Comma-separated URLs, e.g. "https://shop.example.com". Leave out for a generated *.app.hostwolf.net address. */
    domains?: string;
    ports_exposes?: string;
    ports_mappings?: string;
    health_check_enabled?: boolean;
    health_check_path?: string;
    limits_memory?: string;
    limits_cpus?: string;
    /** Start the first deployment right away. */
    instant_deploy?: boolean;
    [key: string]: unknown;
}

export interface CreateGitApplication extends CreateApplicationBase {
    git_repository: string;
    git_branch: string;
    build_pack: Exclude<BuildPack, 'dockerimage'>;
    ports_exposes: string;
    git_commit_sha?: string;
    base_directory?: string;
    publish_directory?: string;
    dockerfile_location?: string;
    install_command?: string;
    build_command?: string;
    start_command?: string;
    is_static?: boolean;
}

export interface CreatePrivateDeployKeyApplication extends CreateGitApplication {
    private_key_uuid: string;
}

export interface CreatePrivateGithubAppApplication extends CreateGitApplication {
    github_app_uuid: string;
}

export interface CreateDockerfileApplication extends CreateApplicationBase {
    /** The Dockerfile content (sent base64-encoded by the SDK). */
    dockerfile: string;
}

export interface CreateDockerImageApplication extends CreateApplicationBase {
    docker_registry_image_name: string;
    docker_registry_image_tag?: string;
    docker_registry_image_digest?: string;
    ports_exposes: string;
}

export interface CreatedApplication {
    uuid: string;
    domains?: string | string[] | null;
    [key: string]: unknown;
}

export interface EnvironmentVariable {
    id?: number;
    uuid: string;
    key: string;
    /** Hidden (null) unless the token has `read:sensitive`, and always for shown-once variables. */
    value: string | null;
    real_value?: string | null;
    is_preview: boolean;
    is_literal: boolean;
    is_multiline: boolean;
    is_shown_once: boolean;
    is_runtime?: boolean;
    is_buildtime?: boolean;
    is_shared?: boolean;
    comment?: string | null;
    /** Attachment-owned connection values cannot be edited while attached. */
    is_attachment_managed?: boolean;
    [key: string]: unknown;
}

export interface EnvVarInput {
    key: string;
    value: string;
    is_preview?: boolean;
    is_literal?: boolean;
    is_multiline?: boolean;
    /** Hide the value in the console and the API after saving. */
    is_shown_once?: boolean;
    comment?: string;
}

/** A team-, project-, environment- or server-wide shared variable. */
export interface SharedEnvironmentVariable {
    id: number;
    key: string;
    value: string | null;
    is_shown_once?: boolean;
    [key: string]: unknown;
}

export type DeploymentStatus = 'queued' | 'in_progress' | 'finished' | 'failed' | 'cancelled-by-user' | (string & {});

export interface Deployment {
    id: number;
    deployment_uuid: string;
    application_id: string;
    application_name: string;
    status: DeploymentStatus;
    commit: string | null;
    commit_message: string | null;
    force_rebuild: boolean;
    is_webhook: boolean;
    is_api: boolean;
    restart_only: boolean;
    rollback: boolean;
    server_id: number;
    server_name: string;
    deployment_url: string | null;
    created_at: string;
    updated_at: string;
    /** JSON-encoded array of log entries (see `parseDeploymentLogs`). */
    logs?: string | null;
    [key: string]: unknown;
}

export interface DeploymentLogLine {
    output: string;
    type?: 'stdout' | 'stderr' | string;
    timestamp?: string;
    hidden?: boolean;
    command?: string | null;
    [key: string]: unknown;
}

export interface DeployResult {
    message: string;
    resource_uuid: string;
    deployment_uuid?: string;
}

export interface QueuedDeployment {
    message: string;
    /** Missing when the request was skipped (e.g. nothing changed). */
    deployment_uuid?: string;
}

/** Customer-safe server response; internal settings and credentials are never returned. */
export interface Server {
    uuid: string;
    name: string;
    description: string | null;
    ip: string;
    is_reachable?: boolean | null;
    is_usable?: boolean | null;
    resources?: ServerResource[];
    [key: string]: unknown;
}

/**
 * The real hardware of one server size in one city, or of one purchased server.
 * `disk_bytes` is the disk as the operating system sees it (GiB = 1,073,741,824 bytes);
 * partitions and the filesystem take their share. `offer_id` changes whenever the machine
 * behind a price changes: send it back as `expected_offer_id` to refuse an upgrade
 * whose machine changed after you looked.
 */
export interface Hardware {
    cpu: number;
    /** MiB (4096 = 4 GiB). */
    ram_mb: number;
    disk_bytes: number;
    /** `shared` or `dedicated` vCPUs of the box. Absent on a server bought before sizes became fixed-RAM slots (2026-11-30). */
    cpu_class?: 'shared' | 'dedicated';
    offer_id: string;
}

/** Server sizes are fixed RAM slots: shared CPU s/m/l/xl = 4/8/16/32 GB RAM, dedicated CPU ds/dm/dl/dxl = the same RAM. vCPU, CPU class and disk are the real box (`Hardware`). */
export type ServerSize = 's' | 'm' | 'l' | 'xl' | 'ds' | 'dm' | 'dl' | 'dxl';

/** A server the team bought (app server or VPS). */
export interface PurchasedServer {
    protected?: boolean;
    /** The real hardware of this server. Null only for an old server whose plan can no longer be read. */
    hardware?: Hardware | null;
    uuid: string;
    kind: 'app' | 'vps' | 'database';
    name: string;
    hostname: string | null;
    ip: string | null;
    size: string;
    /** City key, e.g. "nuremberg" (see `regions.list`). */
    region: string;
    city: string | null;
    os: string | null;
    status: string;
    autoscaled: boolean;
    monthly_price: number;
    hourly_price: number;
    currency: string;
    cancel_at_period_end: boolean;
    /** When this server was stopped because the team's account credit ran out (data kept, nothing billed while stopped). Null otherwise. */
    suspended_for_balance_at?: string | null;
    /** The uuid used by `/servers` and app creation (app servers only). */
    server_uuid: string | null;
    created_at: string | null;
    /** Set only by `servers.create()` on an order that is waiting for payment: the payment page. The server is not created until it is paid. */
    checkout_url?: string | null;
    /** VPS: whether automatic backups are on, and their state. */
    backups?: boolean;
    backups_status?: 'off' | 'enabling' | 'on' | 'disabling' | (string & {});
    /** VPS: how many snapshots it has. */
    snapshot_count?: number;
    /** VPS made from a snapshot: that snapshot's id. */
    source_snapshot_id?: string | null;
    /** VPS: rescue mode (power actions, reboot included, are refused while it is not `off`). */
    rescue?: 'off' | 'starting' | 'on' | 'stopping' | null;
    /** VPS: the web console is a terminal in the browser on every VPS. */
    console_type?: 'ssh' | null;
    /** VPS: the VPS page in the console, where the web console opens. */
    console_url?: string | null;
    /** VPS: the power state it was last verified in. A switched-off VPS still answers status `ready` (the power actions and the web console work). Null when it has not been read yet. */
    power?: 'on' | 'off' | null;
    /** Why the running action or resize takes longer than usual, or why the last one did not finish (a server with status `ready` or `busy`). Null when there is nothing to tell. */
    action_error?: string | null;
    /** Labels on the server. `servers.purchased({ label })` keeps servers that have every one. */
    labels?: Record<string, string>;
    /** `any`, or `1` / `2` for two independent infrastructure groups. */
    placement_group?: 'any' | '1' | '2' | null;
    /** `minimal` skips the package upgrade at first boot. */
    boot?: 'standard' | 'minimal' | null;
    /** Hostwolf agent on the server. */
    agent?: 'full' | 'minimal' | null;
    /** Same value as `agent` when a response uses this name. */
    agent_mode?: 'full' | 'minimal' | null;
    /** How many firewall rules are set. Null means inbound is allowed. */
    firewall?: { inbound: number; outbound: number } | null;
    [key: string]: unknown;
}

/**
 * A snapshot of a VPS's own disk (not its storage volumes). Billed per GB stored each month;
 * `monthly_price` is what this one costs. `server_uuid` is null once the VPS is deleted and the
 * snapshot was kept (`kept: true`); `purge_at` is when it will be deleted automatically, if ever.
 */
export interface VpsSnapshot {
    id: string;
    name: string;
    status: 'creating' | 'ready' | 'deleting' | 'deleted' | 'failed' | (string & {});
    server_uuid: string | null;
    server_hostname: string | null;
    city: string | null;
    /** City key like `nuremberg`; a new VPS from this snapshot is made in this city. */
    region: string;
    /** Size of the VPS when it was taken (s/m/l); a new VPS from it must be this size or bigger. */
    size: string;
    os: string | null;
    size_gb: number | null;
    monthly_price: number | null;
    currency: string;
    created_at: string | null;
    kept: boolean;
    purge_at: string | null;
    [key: string]: unknown;
}

/** `vps.snapshots.listWithPrice`: one VPS's snapshots and the price of storing a snapshot. */
export interface VpsSnapshotList {
    data: VpsSnapshot[];
    /** Price per GB stored per month (billed by the hour), the same for every VPS and city. */
    gb_month_price: number | null;
    currency: string;
}

/** One automatic backup of a VPS. */
export interface VpsBackup {
    /** Opaque id, e.g. "bk_0123456789abcdef0123". */
    id: string;
    created_at: string | null;
    size_gb: number | null;
    status: 'available' | 'creating' | 'failed' | (string & {});
    [key: string]: unknown;
}

/** Automatic backups of a VPS: on/off, the extra monthly price and the backups that exist (one a day, the last 2 kept). */
export interface VpsBackups {
    enabled: boolean;
    status: 'off' | 'enabling' | 'on' | 'disabling' | (string & {});
    /** Extra price a month while on (or what it would cost when off). */
    monthly_price: number | null;
    currency: string;
    /** Backups cost this percentage of the VPS's own monthly price (the same rule for every VPS; e.g. 20). */
    percent_of_vps_price?: number | null;
    backups: VpsBackup[];
    [key: string]: unknown;
}

/** One firewall rule. Inbound rules use `sources`; outbound rules use `destinations`. */
export interface FirewallRule {
    protocol: 'tcp' | 'udp' | 'icmp';
    /** A port (`22`) or a range (`1000-2000`). Omit for icmp. TCP port 25 outbound is always denied. */
    ports?: string | null;
    sources?: string[];
    destinations?: string[];
}

/** A server firewall. Inbound defaults to deny. Empty outbound allows outbound except TCP port 25. */
export interface Firewall {
    inbound: FirewallRule[];
    outbound: FirewallRule[];
    /** `servers.firewall.set` on a VPS: rules that let no SSH (tcp port 22) in lock you out until the firewall is cleared, so the API refuses them (422 `ssh_not_allowed`) unless this is true. */
    confirm_no_ssh?: boolean;
}

/** `servers.firewall.get`: `rules` is null when no firewall is set (inbound allowed). */
export interface FirewallState {
    rules: Firewall | null;
    status: 'applied' | 'pending' | 'error' | (string & {});
    error?: string | null;
}

/** What an app server forwards its container logs to (`servers.logDrains.get`). The keys and the custom configuration are only present with the read:sensitive permission. */
export interface LogDrainSettings {
    is_logdrain_newrelic_enabled: boolean;
    logdrain_newrelic_base_uri: string | null;
    is_logdrain_axiom_enabled: boolean;
    logdrain_axiom_dataset_name: string | null;
    is_logdrain_custom_enabled: boolean;
    logdrain_newrelic_license_key?: string | null;
    logdrain_axiom_api_key?: string | null;
    logdrain_custom_config?: string | null;
    logdrain_custom_config_parser?: string | null;
}

/** Body of `servers.logDrains.set`: only the fields you change. One destination can be on at a time. */
export type LogDrainInput = Partial<Omit<LogDrainSettings, 'logdrain_newrelic_license_key' | 'logdrain_axiom_api_key' | 'logdrain_custom_config' | 'logdrain_custom_config_parser'>> & {
    logdrain_newrelic_license_key?: string | null;
    logdrain_axiom_api_key?: string | null;
    logdrain_custom_config?: string | null;
    logdrain_custom_config_parser?: string | null;
};

/** Body of `servers.create`. Paid from account credit by the hour. */
export interface CreateVpsInput {
    size: string;
    /** City key from `servers.regions`. */
    region: string;
    /** Operating system id. Pass this or `snapshot_id`. */
    os?: string;
    snapshot_id?: string;
    /** OpenSSH public keys. At least one key overall, here or in `ssh_key_ids`, and at most 20 in all. */
    ssh_public_keys?: string[];
    /** Ids of the team's saved SSH keys (`sshKeys.list`), installed next to `ssh_public_keys`. */
    ssh_key_ids?: number[];
    /** Cloud-init (`#cloud-config` or `#!`), at most 16 KiB. Not returned. */
    user_data?: string;
    labels?: Record<string, string>;
    /** 1 to 20. Default 1. */
    count?: number;
    boot?: 'standard' | 'minimal';
    agent?: 'full' | 'minimal';
    placement_group?: 'any' | '1' | '2';
    /** Applied before the server is reported ready. */
    firewall?: Firewall | null;
    /** The most you accept to pay per month for this call (the quote's monthly total). A higher live price is refused with 409 `price_changed` before anything is created or charged. `expected_monthly_price` is the older name (it answers 422). */
    max_price_monthly?: number;
}

/**
 * Order an app server, a database server, a storage server or a VPS.
 * An app, database or storage order returns `checkout_url` when the first month is not covered by account credit.
 * A storage server is `kind: 'database'` with `purpose: 'storage'` and `volume_gb`.
 */
export interface CreateServerInput {
    kind: 'app' | 'vps' | 'database';
    size: string;
    /** City key from `servers.regions`. */
    region: string;
    os?: string;
    snapshot_id?: string;
    /** Database servers only. `storage` orders a storage server. */
    purpose?: 'storage';
    /** Size of the storage volume, in GB. Required with `purpose: 'storage'`. */
    volume_gb?: number;
    /** Refuse the order if the machine behind this price has changed. */
    expected_offer_id?: string;
    ssh_public_keys?: string[];
    /** VPS only: ids of the team's saved SSH keys (`sshKeys.list`), installed next to `ssh_public_keys`. */
    ssh_key_ids?: number[];
    user_data?: string;
    labels?: Record<string, string>;
    count?: number;
    boot?: 'standard' | 'minimal';
    agent?: 'full' | 'minimal';
    placement_group?: 'any' | '1' | '2';
    firewall?: Firewall | null;
    /** The most you accept to pay per month for this call (the quote's monthly total). A higher live price is refused with 409 `price_changed` before anything is created or charged. `expected_monthly_price` is the older name (it answers 422). */
    max_price_monthly?: number;
}

/** `POST /hostwolf/servers`. `checkout_url` is null when account credit covers the first month. */
export interface ServerOrder {
    servers: PurchasedServer[];
    checkout_url: string | null;
}

/** Resume an unpaid order. `checkout_url` is null when account credit covers it and the server starts. */
export interface ServerCheckout {
    server: PurchasedServer;
    checkout_url: string | null;
}

/** Name, description and deployment limits on the app server record. */
export interface ServerSettingsInput {
    name?: string;
    description?: string | null;
    /** Deployment timeout in seconds. */
    dynamic_timeout?: number;
    concurrent_builds?: number;
    deployment_queue_limit?: number;
}

/**
 * `vps.action`: `rebuild` wipes the disk and needs `os` and `confirm: true`. `reset` is a hard reset
 * (a forced power cycle for a VPS that no longer answers to `reboot`): everything in RAM is lost, so it
 * needs `confirm: true` too.
 */
export interface VpsPowerAction {
    action: 'reboot' | 'poweroff' | 'poweron' | 'rebuild' | 'reset';
    os?: string;
    confirm?: boolean;
}

export type WebhookEvent =
    | 'server.created'
    | 'server.ready'
    | 'server.failed'
    | 'server.deleted'
    | 'server.abuse_report'
    | 'server.abuse_suspended'
    | 'server.abuse_released'
    | 'team.credit_low'
    | 'team.credit_stopped'
    | 'team.credit_restored'
    | 'team.credit_deletion_scheduled'
    | 'database.maintenance_scheduled'
    | 'database.storage_grown'
    | 'slice.abuse_suspected'
    | 'slice.abuse_action'
    | 'slice.abuse_cleared'
    | 'team.abuse_review';

/** One abuse report matched to a server. `open` means it has not been resolved and the server has not been stopped for it. */
export interface AbuseCase {
    id: string;
    /** `server` for a report about a server; a slice case says `slice` (see SliceAbuseCase). */
    scope?: 'server';
    status: 'open' | 'resolved' | 'suspended' | 'released';
    server_uuid: string | null;
    /** The address the report says sent the traffic. */
    source_ip: string;
    ports: string[];
    destinations: string[];
    times: string[];
    subject: string;
    body: string;
    received_at: string;
    /** When an open case is stopped if it is still open. */
    deadline: string | null;
    resolved_at: string | null;
    suspended_at: string | null;
    /** When an admin release cleared the lock. */
    released_at: string | null;
    action_taken: string | null;
    tenant_ref: string | null;
}

/** The closed list of abuse types of a slice case. */
export type SliceAbuseType = 'mining' | 'outbound_mail' | 'network_scan' | 'high_traffic' | 'phishing' | 'malware' | 'copyright' | 'legal' | 'other';

/**
 * An abuse notice about one slice. `open`: the slice runs until `deadline` (which never moves) and is then stopped; `suspended`: it was stopped (nothing is deleted);
 * `resolved`: the case is closed (`cleared_by` says how). `ackable` is true while you can still answer it once with `ack`.
 */
export interface SliceAbuseCase {
    id: string;
    scope: 'slice';
    status: 'open' | 'suspended' | 'resolved';
    slice_id: string;
    workspace: string;
    type: SliceAbuseType;
    /** One fixed sentence per type. */
    reason: string;
    /** What Hostwolf does or did to the slice. */
    action: 'network_cut' | 'stop';
    detected_at: string;
    deadline: string | null;
    grace_ends_total: string | null;
    reference: string | null;
    ackable: boolean;
    cleared_by: 'customer_ack' | 'customer_stop' | 'customer_delete' | 'hostwolf' | null;
    cleared_at: string | null;
    action_taken: string | null;
    tenant_ref: string | null;
}

/** A case of either kind, told apart by `scope`. */
export type AnyAbuseCase = AbuseCase | SliceAbuseCase;

export interface AbuseCaseList {
    abuse_cases: AnyAbuseCase[];
}

/** The one answer to a slice case. Both fields are required. */
export interface AckAbuseCaseInput {
    /** What you did about the notice. At most 2000 characters. */
    action_taken: string;
    /** Your own reference of the end-user the notice is about. At most 200 characters. */
    tenant_ref: string;
}

export interface ResolveAbuseCaseInput {
    /** What you did about the report. At most 2000 characters. */
    action_taken: string;
    tenant_ref?: string | null;
}

/** Team lifecycle webhook. `secret` is present only on the response that created or rotated it. */
export interface WebhookSettings {
    /** Without the `read:sensitive` ability the URL is shown as `https://host/***` and `url_redacted` is true. */
    url: string | null;
    /** true when `url` is shortened because the token may not read secrets. Do not send a redacted URL back. */
    url_redacted?: boolean;
    enabled: boolean;
    events: WebhookEvent[];
    secret_set?: boolean;
    secret?: string | null;
    [key: string]: unknown;
}

export interface WebhookInput {
    url?: string | null;
    enabled: boolean;
    events: WebhookEvent[];
    /** Generate a new secret. The previous secret stops working. */
    rotate?: boolean;
}

/** A one-click payment link emailed to the team admins when the balance falls under a threshold (nothing is charged until it is paid). */
export interface AutoRecharge {
    enabled: boolean;
    threshold_cents: number | null;
    amount_cents: number | null;
    monthly_cap_cents: number | null;
    card?: { brand: string | null; last4: string | null } | null;
    last?: { status: string; amount_cents: number; at: string | null; error: string | null } | null;
    [key: string]: unknown;
}

export interface AutoRechargeInput {
    enabled: boolean;
    threshold_cents: number;
    amount_cents: number;
    /** Most cents of payment links paid in a UTC month. Null clears the cap. */
    monthly_cap_cents?: number | null;
}

/** Answer of a restore or snapshot delete (`restoring`, `deleting`). */
export interface VpsActionResult {
    status: string;
    message?: string;
    [key: string]: unknown;
}

/** One reverse DNS (PTR) record: the name a VPS address resolves to, what mail servers and some networks judge an address by. */
export interface VpsRdnsRecord {
    /** The VPS address this record is about. */
    ip: string;
    /** 4 (IPv4) or 6 (IPv6). */
    family: 4 | 6;
    /** The name the address resolves to now. Null when there is none, or when it would name the cloud provider. */
    hostname: string | null;
    /** The name the address gets without a custom one. Null when there is none, or when it would name the cloud provider. */
    default: string | null;
    /** True while the current name is one you set; false while the default name is in place. */
    custom: boolean;
}

/** Answer of `vps.rdns.list`, `set` and `clear`: every address of the VPS with its PTR name, IPv4 first. */
export interface VpsRdnsList {
    records: VpsRdnsRecord[];
}

/** `vps.metrics` range: the last hour (one point per minute), day (per 6 minutes) or week (per 42 minutes). */
export type VpsMetricsRange = '1h' | '24h' | '7d';

/** One point `[unix time of the start of the bucket, value]`. */
export type VpsMetricsPoint = [number, number];

/**
 * Answer of `vps.metrics`. The agent on the VPS is the source, so the numbers mean the same on every VPS
 * and location. Every series has at most 240 points, oldest first, each the average over one bucket; a
 * period without a sample (VPS off, agent silent) is a gap with no point, not a zero.
 */
export interface VpsMetrics {
    range: VpsMetricsRange;
    /** Length of one bucket: 60 (`1h`), 360 (`24h`) or 2520 (`7d`). */
    step_seconds: number;
    series: {
        /** CPU in use, percent of all cores. */
        cpu: VpsMetricsPoint[];
        /** Memory in use without the file cache, percent. */
        mem: VpsMetricsPoint[];
        /** Use of the root filesystem, percent. */
        disk: VpsMetricsPoint[];
        /** Bytes per second received on the public network interfaces. */
        net_rx: VpsMetricsPoint[];
        /** Bytes per second sent on the public network interfaces. */
        net_tx: VpsMetricsPoint[];
    };
    /** The newest stored sample, or null when the VPS never reported one. */
    latest: {
        cpu: number;
        mem: number;
        disk: number;
        net_rx: number;
        net_tx: number;
        /** Size of the root filesystem in bytes. */
        disk_total: number | null;
        /** When the sample was taken (ISO 8601, UTC). */
        at: string;
    } | null;
    /** Whether the agent on the VPS is reporting now. */
    agent_online: boolean;
}

/** A key of the team's SSH-key library: a named public key to pick when ordering a VPS or adding a key to a running one. */
export interface TeamSshKey {
    id: number;
    name: string;
    /** The OpenSSH public key line. */
    public_key: string;
    /** SHA256 of the key blob, as `ssh-keygen -lf` prints it. Unique per team. */
    fingerprint: string;
    comment?: string;
    created_at: string;
    created_by?: { id: number; name: string | null } | null;
}

/** Answer of `sshKeys.list`: the team's keys, oldest first. */
export interface TeamSshKeyList {
    keys: TeamSshKey[];
}

/** Input of `sshKeys.add`. The name is unique per team (1 to 64 characters); a team keeps at most 50 keys. */
export interface AddTeamSshKeyInput {
    name: string;
    public_key: string;
}

/** One SSH key Hostwolf knows on a VPS. */
export interface VpsSshKey {
    /** SHA256 of the key blob. Names the key in `vps.keys.remove`. */
    fingerprint: string;
    comment: string;
    /** The name of the team's key it came from (`library`), else null. */
    name: string | null;
    /** `order`: a key of the order; `library`: picked from the team's keys; `added`: pasted on the VPS. */
    source: 'order' | 'library' | 'added';
    /** `present` only when the VPS lists the key when its keys were last read; `pending`: not read back yet; `failed`: see `error`; `removing`: in progress. */
    state: 'pending' | 'present' | 'removing' | 'failed';
    error: string | null;
    key_id: number | null;
    public_key: string;
    created_at: string;
    updated_at: string;
}

/** Answer of `vps.keys.list`, `add`, `remove` and `refresh`. */
export interface VpsSshKeyList {
    keys: VpsSshKey[];
    /** Keys the VPS listed that Hostwolf did not record (put there without Hostwolf). Remove them by fingerprint. */
    other: { fingerprint: string; comment: string }[];
    /** When the VPS last listed its keys; null when it never did. */
    checked_at: string | null;
}

/** Input of `vps.keys.add`: a key of the team (`key_id`), or a pasted `public_key` (kept in the team's keys with `save_to_library`, which needs a `name` unless the team has the key already). */
export type AddVpsSshKeyInput =
    | { key_id: number }
    | { public_key: string; name?: string; save_to_library?: boolean };

/** Answer of `servers.delete`: the purchased server, now `deleting` (or `deleted` if it already was). */
export interface ServerDeleteResult {
    message: string;
    server: PurchasedServer;
}

export interface ServerResource {
    uuid: string;
    name: string;
    type: string;
    status: string;
    [key: string]: unknown;
}

export interface ServerDomains {
    ip: string;
    domains: string[];
}

/** New redis databases run Valkey 8; valkey is accepted as an alias. Existing Redis rows remain readable. */
export type ManagedDatabaseEngine = 'postgres' | 'mariadb' | 'mysql' | 'redis' | 'valkey' | (string & {});

export type ManagedDatabaseTier = 'small' | 'medium' | 'large' | (string & {});

/** Memory, CPU and storage a tier reserves. */
export interface ManagedDatabaseLimits {
    memory_mb: number;
    cpu_millis: number;
    storage_gb: number;
    [key: string]: unknown;
}

/** What a placement leaves for another database. Null while the server is not running. */
export interface ManagedDatabaseRoom {
    memory_mb: number;
    cpu_millis: number;
    storage_gb: number;
}

/** Where a database runs: on a team app server (included, free) or a team database server. */
export type DatabasePlacement =
    | { kind: 'included'; server_uuid: string }
    | { kind: 'own'; server_id: string }
    | { kind: string; [key: string]: unknown };

/** Latest measured usage of a database; every field is null when it is not available (yet). */
export interface ManagedDatabaseUsage {
    disk_used_bytes: number | null;
    disk_total_bytes: number | null;
    disk_used_percent: number | null;
    connections: number | null;
    max_connections: number | null;
    measured_at: string | null;
}

/** A database server that can be ordered together with a database (`placement: { kind: 'new', size, city }`). */
export interface DatabaseServerOption {
    /** The city key to send as `placement.city`. */
    city: string;
    name: string;
    sizes: { size: ServerSize; cpu: number | null; ram_mb: number; disk_gb: number | null; monthly_price: number; hourly_price: number; currency: string }[];
}

/** The answer of `rotatePassword`: the reset runs as an operation; the apps listed there need a redeploy to read the new password. */
export interface ManagedDatabasePasswordReset {
    message: string;
    operation_id: string;
    apps_to_redeploy: { uuid: string; name: string; keys: string[] }[];
}

/** Roles of an extra database user: `read_only` (SELECT / ACL +@read), `read_write` (data changes / +@read +@write), `admin` (everything in its own database, no superuser). */
export type ManagedDatabaseUserRole = 'read_only' | 'read_write' | 'admin';

/** One extra login of a database. `status` is `ready` once its operation has succeeded (`creating`, `deleting` and `failed` are the others). */
export interface ManagedDatabaseUser {
    name: string;
    role: ManagedDatabaseUserRole;
    status: string;
    created_at: string | null;
}

/** The answer of `users`: the extra logins, how many a database may have and the roles you can give. */
export interface ManagedDatabaseUsers {
    users: ManagedDatabaseUser[];
    limit: number;
    roles: ManagedDatabaseUserRole[];
}

/** The answer of `createUser` and `rotateUserPassword`. `user.password` is in this answer only: it is never shown again. */
export interface ManagedDatabaseUserSecret {
    message: string;
    operation_id: string;
    user: { name: string; role: ManagedDatabaseUserRole; password: string };
}

export type PostgresVersion = '16' | '17';
export type PostgresExtension = 'vector' | 'postgis' | 'pg_trgm' | 'uuid-ossp' | 'citext' | 'hstore' | 'pgcrypto' | 'unaccent' | 'pg_stat_statements';

export interface ManagedDatabase {
    uuid: string;
    /** Database name, accepted by the CLI when unambiguous. It is exactly the name that was asked for (lowercase letters, digits and underscores); a name that does not fit is refused with a 422 that names the one to use, never renamed. */
    name?: string | null;
    engine: ManagedDatabaseEngine;
    /** Existing databases without this field run 16; new Postgres defaults to 17. */
    version?: PostgresVersion | null;
    extensions?: PostgresExtension[];
    /** false: created before pgvector/PostGIS shipped; enabling either restarts it once (`confirmRestart`). */
    extensions_ready?: boolean | null;
    /** '17' while this Postgres 16 database can be upgraded (`databases.upgrade`); null otherwise (17, high availability, not Postgres). */
    upgrade_to?: '17' | null;
    /** Set after an upgrade: the version it came from, and when. Backups from before it stay Postgres 16. */
    upgraded_from?: PostgresVersion | null;
    upgraded_at?: string | null;
    tier: ManagedDatabaseTier | null;
    placement: DatabasePlacement | null;
    limits: ManagedDatabaseLimits;
    /** Latest measured disk and connection use. */
    usage?: ManagedDatabaseUsage;
    /** creating, ready, moving, deleting, deleted, failed… */
    status: string;
    /** The variable `attach` writes the URL to: DATABASE_URL, or REDIS_URL for Redis. */
    env_key: 'DATABASE_URL' | 'REDIS_URL' | string;
    /** Stays the same across moves, e.g. db-<hex>.db.app.hostwolf.net. */
    hostname?: string | null;
    /** Direct engine port (5432 / 3306 / Redis port). */
    port?: number | null;
    /** Pooler port: PgBouncer 6432, ProxySQL 6033; 0 for Redis (no pooler). */
    pooled_port?: number | null;
    /** 'pooled': clients connect through the seamless-move endpoint; 'direct': they do not (see `endpoint_note`); null: not applicable or not known yet. */
    endpoint_path?: 'pooled' | 'direct' | null;
    /** Plain-language reason when `endpoint_path` is 'direct'. */
    endpoint_note?: string | null;
    /** Whether the endpoint tier is OFFERED in this database's location. false: the database is on the direct path for good (moves briefly reconnect clients), not because a pair is still being built. null: not applicable. */
    endpoint_available?: boolean | null;
    /** A running move, restore or backup; see `operation`. */
    operation_id?: string | null;
    /** Why the last operation failed, if it did. */
    error_code?: string | null;
    last_backup_at?: string | null;
    /** Backup storage in use, and how much of it is free (twice the storage) vs billable. */
    backup_bytes: number;
    backup_included_bytes: number;
    backup_billable_gb: number;
    /** Always null now — the shared plans are retired; kept so old code keeps working. */
    plan?: ManagedDatabaseTier | null;
    /** Whether the statements that took longest are being recorded: 'on' (every new database), 'needs_enable' (made before tracking existed: `enableSlowQueryTracking` turns it on with one restart), 'unsupported' (this database cannot), 'unknown' (not asked yet). */
    slow_query_tracking?: ManagedDatabaseSlowQueryState | 'unknown';
    /** Statements slower than this many milliseconds count as slow (10 to 60000; `setSlowQuerySettings` changes it). */
    slow_query_threshold_ms?: number;
    created_at: string | null;
    [key: string]: unknown;
}

export interface ManagedDatabaseCatalog {
    postgres_versions?: PostgresVersion[];
    postgres_default_version?: PostgresVersion;
    postgres_extensions?: PostgresExtension[];
    /** The Postgres versions high availability supports (16); a database created on 17 cannot get it. */
    ha_postgres_versions?: PostgresVersion[];
    /** Database servers that can be ordered with a database: per city the sizes and their monthly price (the database is free on it). Create with `placement: { kind: 'new', size, city }`. */
    database_server_options?: DatabaseServerOption[];
    engines: string[];
    tiers: Record<string, ManagedDatabaseLimits>;
    /** App servers an `included` database can run on, free. */
    app_servers: { server_uuid: string; name: string; size: string; room: ManagedDatabaseRoom | null }[];
    /** Database servers an `own` database can run on; ordered in the console, not over the API. */
    database_servers: { server_id: string; city: string | null; size: string; status: string; /** Whether the endpoint tier (seamless moves) is offered in this server's location; false: direct path only, and an order with `endpoint_tier: 'required'` is refused (409 `endpoint_tier_unavailable`). */ endpoint_tier?: boolean | null; databases: number; room: ManagedDatabaseRoom | null }[];
    currency: string;
}

export interface ManagedDatabaseConnection {
    env_key: string;
    /** URL with the password (the default for apps; for SQL it equals `direct_url`); TLS required. Postgres: `sslmode=require` (works the first time in every client). */
    url: string;
    /** Direct URL: migrations, LISTEN/NOTIFY, session settings, long transactions. Null for Redis. */
    direct_url?: string | null;
    /** Postgres: `url` that also checks the server certificate and host name (`sslmode=verify-full&sslrootcert=system`, libpq 16 or newer). Null for other engines. */
    verified_url?: string | null;
    /** Postgres: the same for `direct_url`. */
    verified_direct_url?: string | null;
    direct_env_key?: string | null;
    /** How many direct connections the tier allows. */
    direct_connections?: number | null;
}

/** Where to move a database: a team app server (free), a team database server, or a new database server (the city's app-server price). */
export type MoveTarget =
    | { kind: 'included'; server_uuid: string }
    | { kind: 'own'; server_id: string }
    | { kind: 'new'; size: ServerSize | (string & {}); city: string };

export interface ManagedDatabaseMoveQuote {
    quote: { id: string; monthly_price: number; expires_at: string };
    /** Always true: writes pause while the data is copied (about a minute per GB). */
    write_pause: boolean;
}

/** What upgrading a Postgres 16 database to 17 would do. */
export interface ManagedDatabaseUpgradeQuote {
    from: PostgresVersion;
    to: PostgresVersion;
    /** Always 0: the 17 database runs on the same server. */
    monthly_price: number;
    /** Always true: writes pause while the data is copied and switched. */
    write_pause: boolean;
    /** About how long the database does not accept connections: a minute plus the copy, which depends on the size and the database's CPU share (a 280 MB Small database took about 17 minutes). */
    downtime_seconds: number;
    /** false: the size could not be measured, so `downtime_seconds` is only the fixed minute. Use `seconds_per_gib` instead. */
    downtime_known?: boolean;
    /** About how many seconds the copy takes per GiB of data at this size (rounded up). */
    seconds_per_gib?: number;
    /** `live` when the database stays reachable and only writes pause for a moment; `paused` when it stops accepting writes for `downtime_seconds`. */
    execution_mode?: 'live' | 'paused';
    /** The write pause in words when the upgrade runs `live` (for example "about 10 seconds"): say this one, not `downtime_seconds`. */
    estimated_write_pause?: string;
    database_bytes: number;
    /** false: the server has no room for the copy yet; the upgrade is refused until it does. */
    enough_space?: boolean | null;
    /** false: the server could not be asked right now (size and room unknown). */
    checked: boolean;
}

export interface ManagedDatabaseMoveResult {
    message: string;
    /** Follow it with `operation`. */
    operation_id: string;
}

/** What turning on high availability for a database costs: its server stays, two more of the same size in the same city are added. */
export interface ManagedDatabaseHaQuote {
    engine: string;
    /** The team database server the database runs on (`srv_…`). */
    server_id: string;
    size: string;
    city: string;
    /** Always 2. */
    new_servers: number;
    /** `USD`. */
    currency: string;
    /** What the database costs a month now (its server). */
    monthly_price: number;
    /** What each of the two new servers costs a month. */
    new_monthly_price: number;
    /** What high availability adds a month (`new_servers * new_monthly_price`). */
    extra_monthly_price: number;
    /** What the database costs a month with high availability. Send it as `expectedTotalPrice`. */
    total_monthly_price: number;
}

/** One server of a highly available database. */
export interface ManagedDatabaseHaMember {
    /** The `candidate` of a switchover. */
    server_id: string;
    /** `primary` (the leader), `replica`, `sync_standby` (the synchronous standby) or `unknown`, as the cluster reports it. */
    role: string;
    /** ready, pending, failed, deleted… */
    status: string;
    /** Read-only connection host of a replica; empty for the leader. */
    read_hostname?: string | null;
    /** True: this standby holds every write, so a planned switchover may make it the leader. False: it may be behind (null: not known yet). */
    synchronous?: boolean | null;
}

export interface ManagedDatabaseHaEvent {
    sequence: number;
    type: string;
    from?: string;
    to?: string;
    at: string;
}

/** The answer of `enableHa` and `switchover`: what was done, in a sentence, and the cluster as it is now. */
export interface ManagedDatabaseHaChange {
    /** Says when the request was a repeat of one already answered ("sent again", "is the leader now"). */
    message: string;
    ha: ManagedDatabaseHa;
}

/** A database with high availability (three servers): the answer of `ha`, and the `ha` of `enableHa` and `switchover`. */
export interface ManagedDatabaseHa {
    /** `ready`, or a change that is running: `creating`, `resizing`, `replacing`, `deleting`, `suspending`, `resuming`. */
    status: string;
    /** The step of a running change (`ready` when nothing runs). */
    step?: string | null;
    size?: string | null;
    city?: string;
    /** The `server_id` of the leader. */
    leader?: string | null;
    generation?: number;
    /** Why the last change stopped (`acl_out_of_sync`, …); null when it did not. */
    error_code?: string | null;
    /** What can be done to this cluster by request: `switchover` is false for an engine that cannot change its leader this way. */
    capabilities?: { resize?: boolean; replace?: boolean; switchover?: boolean };
    /** The port the replicas answer read-only queries at; null when there is none. */
    read_port?: number | null;
    members: ManagedDatabaseHaMember[];
    /** Newest last: leader changes and other events. */
    events?: ManagedDatabaseHaEvent[];
    [key: string]: unknown;
}

/** The window a database can be restored to: `supported` is false (with a `reason`) for anything but a standalone PostgreSQL database on your own database server. */
export interface ManagedDatabaseRestoreWindow {
    supported: boolean;
    reason?: string | null;
    /** The oldest time that can be restored to (UTC, ISO 8601). */
    earliest?: string | null;
    /** The newest time that can be restored to (UTC, ISO 8601). */
    latest?: string | null;
}

/**
 * The trusted sources of a database (its IP allowlist): the addresses that may connect, on top of the password. The list is
 * enforced on the servers that expose the database, so `status` says how far they have it. `open` is true when nothing is
 * restricted (empty `sources`, `allow_team_servers` false): anyone with the password may connect, as before.
 */
export interface ManagedDatabaseTrustedSources {
    /** Addresses and CIDR ranges that may connect, normalised by the API (`192.0.2.7` becomes `192.0.2.7/32`). Empty: no list. */
    sources: string[];
    /** This team's own servers may connect too (resolved again whenever a server is added, removed or changes address). */
    allow_team_servers: boolean;
    /** True when there is no restriction: anyone with the password may connect. */
    open: boolean;
    /** `open`; `applying` while the servers get the list; `applied` once every server enforces it; `failed` (see `errors`). */
    status: 'open' | 'applying' | 'applied' | 'failed';
    /** Servers that enforce the list. */
    hosts_total: number;
    /** Of those, the servers that confirmed the current list. */
    hosts_applied: number;
    /** Why a server has not applied the list: `agent_offline`, `agent_update_required`, `firewall_unavailable`, `apply_failed`, `hash_mismatch`, `agent_unreachable`. */
    errors: string[];
    /** The team servers `allow_team_servers` resolves to right now. */
    team_server_count: number;
    /** When the list was set last (null: never). */
    updated_at: string | null;
    /** Only in the answer of `setTrustedSources`: the saved list does not include the caller's address (possible only with `confirmLockout`). */
    excludes_caller?: boolean;
    [key: string]: unknown;
}

/** What `setTrustedSources` replaces the list with: the whole list, so every address that is not in it is refused. */
export interface SetTrustedSourcesInput {
    /** IP addresses or CIDR ranges that may connect (at most 50). Empty with `allowTeamServers` false: the database is open again. */
    sources: string[];
    /** Also let this team's own servers (apps, VPS and database servers) connect. */
    allowTeamServers: boolean;
    /** The address that must stay allowed (default: the address the request comes from); name it when the request goes through a proxy or a tunnel. */
    callerIp?: string;
    /** Save a list that does not include the caller's address anyway: every client from that address is locked out. */
    confirmLockout?: boolean;
}

/** The answer of `restoreToTime`: the database (new, or this one) and the operation to follow with `operation(id)`. */
export interface ManagedDatabaseRestoreStarted {
    database: ManagedDatabase;
    operation_id: string | null;
}

/** A move, restore or backup operation. */
export interface ManagedDatabaseOperation {
    id: string;
    kind: string;
    /** pending, running, succeeded, failed. */
    status: string;
    step?: string | null;
    error_code?: string | null;
    [key: string]: unknown;
}

// ---- Database metrics and slow queries ------------------------------------------------

/** One measurement of a series: `t` is the Unix time in seconds, `v` the value at it. */
export interface ManagedDatabaseMetricPoint {
    t: number;
    v: number;
}

/** The answer of `databases.metrics`: every series of the range, always present (possibly empty), and the chart ceilings. */
export interface ManagedDatabaseMetrics {
    database_id: string;
    engine: ManagedDatabaseEngine;
    range: ManagedDatabaseMetricsRange;
    /** Start and end of the range (UTC, ISO 8601). */
    from: string;
    to: string;
    /** 300 over 1h and 24h (one point every 5 minutes), 2040 over 7d; at most 300 points per series. */
    interval_seconds: number;
    /** 'empty': no measurement yet (a new database gets its first one within about 5 minutes); every series is then []. */
    state: 'ok' | 'empty';
    /** When the last point was taken (UTC, ISO 8601); null when empty. */
    measured_at: string | null;
    series: {
        /** 0 to 100: the share of the CPU the database bought. */
        cpu_percent: ManagedDatabaseMetricPoint[];
        memory_used_bytes: ManagedDatabaseMetricPoint[];
        /** [] for an included database (no disk of its own). */
        disk_used_bytes: ManagedDatabaseMetricPoint[];
        connections: ManagedDatabaseMetricPoint[];
        /** Postgres: committed plus rolled back transactions per second; MySQL and MariaDB: questions per second; Redis and Valkey: operations per second. */
        queries_per_second: ManagedDatabaseMetricPoint[];
    };
    /** Chart ceilings; null when unknown. */
    limits: {
        memory_bytes: number | null;
        disk_bytes: number | null;
        connections: number | null;
        cpu_millis: number | null;
    };
}

export type ManagedDatabaseMetricsRange = '1h' | '24h' | '7d';

/** The slow query tracking of a database: 'on', 'needs_enable' (made before tracking existed: one restart turns it on), 'unsupported' (cannot: a high-availability cluster, …), 'unavailable' (the engine could not be asked now: retry). */
export type ManagedDatabaseSlowQueryState = 'on' | 'needs_enable' | 'unsupported' | 'unavailable';

/** One of the statements that took longest (the 50 with the most total time): normalised text only, never a value. */
export interface ManagedDatabaseSlowQuery {
    statement: string;
    /** Redis and Valkey only: the number of arguments of the command (the statement is then just the command name). */
    arguments?: number;
    calls: number;
    mean_ms: number;
    max_ms: number;
    total_ms: number;
    /** When the statement was last seen (UTC, ISO 8601); null when it was not. */
    last_seen: string | null;
}

/** The answer of `databases.slowQueries`: the tracking state, the threshold and the statements (possibly []). */
export interface ManagedDatabaseSlowQueries {
    database_id: string;
    engine: ManagedDatabaseEngine;
    state: ManagedDatabaseSlowQueryState;
    threshold_ms: number;
    default_threshold_ms: number;
    min_threshold_ms: number;
    max_threshold_ms: number;
    /** Only with `state: 'needs_enable'`: whether turning tracking on restarts the database (false for Redis and Valkey). */
    restart_required?: boolean;
    /** Only with `state: 'needs_enable'`: the measured downtime of this engine's restart in seconds; null when not measured yet (then: a short interruption, usually under a minute). */
    restart_seconds?: number | null;
    queries: ManagedDatabaseSlowQuery[];
}

/** The answer of `databases.setSlowQuerySettings`: the threshold now in force. */
export interface ManagedDatabaseSlowQuerySettings {
    database_id: string;
    threshold_ms: number;
}

/** The answer of `databases.enableSlowQueryTracking` when tracking was already on: nothing was restarted. */
export interface ManagedDatabaseSlowQueryTrackingEnabled {
    database_id: string;
    state: 'on';
    operation: null;
}

// ---- Storage volumes, traffic, regions ------------------------------------------------

/** A block storage volume of a purchased server (or a detached one). */
export interface Volume {
    id: string;
    /** The purchased server it is on (for a detached volume: the server it was on). */
    server_uuid: string | null;
    /** City key, e.g. "nuremberg". */
    region: string;
    size_gb: number;
    resize_to: number | null;
    /** creating, attaching, mounting, ready, resizing, restoring, detaching, detached, deleting, deleted, failed */
    status: string;
    mount_path: string;
    mounted: boolean;
    used_bytes: number | null;
    total_bytes: number | null;
    /** Grows at 85% full by 25% (at least 10 GB) up to this size; 0 = off. */
    autogrow_max_gb: number;
    /** Nightly backups, kept 7 days, billed per GB stored. */
    backups: boolean;
    backup_running: boolean;
    last_backup_at: string | null;
    backup_count: number;
    backup_bytes: number;
    /** Billed right now. A volume you detached stays billed; volumes of a deleted server are free until `kept_until`. */
    billed: boolean;
    monthly_price: number | null;
    hourly_price: number | null;
    backup_monthly_price: number | null;
    currency: string;
    /** Detached volume of a deleted server: free until then, then deleted. */
    kept_until: string | null;
    restore: { backup_id: string | null; status: string | null; started_at: string | null; finished_at: string | null } | null;
    /** Only when the server could not mount it itself: run these as root once. */
    manual_commands: string[];
    created_at: string | null;
    [key: string]: unknown;
}

export interface VolumeQuote {
    size_gb: number;
    monthly_price: number;
    hourly_price: number;
    currency: string;
    /** Backups are billed per GB stored; this is their price if the volume were full. */
    backups_monthly_price_if_full?: number | null;
    /** For an auto-grow limit: the limit and the price once the volume has grown to it. */
    autogrow_max_gb?: number;
    autogrow_max_monthly_price?: number;
    autogrow_max_hourly_price?: number;
    /** For a change to an existing volume: what it costs now. */
    current_monthly_price?: number | null;
}

export interface AttachDatabaseOptions {
    /** Save the URL under this name instead of DATABASE_URL / REDIS_URL (letters, digits, underscores). */
    envKey?: string;
    /** Replace variables the app already has with another value. */
    overwrite?: boolean;
}

export interface VolumeOffer {
    available: boolean;
    min_gb: number | null;
    max_gb: number | null;
    quote: VolumeQuote | null;
}

export interface VolumeBackup {
    id: string;
    time: string;
    bytes: number | null;
}

export interface CreateVolumeInput {
    size_gb: number;
    /** Nightly backups (default true). */
    backups?: boolean;
    /** Auto-grow limit in GB (default 0 = off). */
    autogrow_max_gb?: number;
    /** The most you accept to pay per month for this call (the quote's monthly total). A higher live price is refused with 409 `price_changed` before anything is created or charged. `expected_monthly_price` is the older name (it answers 422). */
    max_price_monthly?: number;
}

export interface ServerTraffic {
    server_uuid: string;
    /** YYYY-MM (UTC). */
    month: string;
    outbound_bytes: number;
    /** e.g. "12.4 GB". */
    outbound: string;
    /** 1 TB a month is included with every server. */
    included_bytes: number;
    overage_bytes: number;
    price_per_gb: number;
    /** What this month's traffic costs so far (added to the next invoice). */
    bill_so_far: number;
    currency: string;
    sampled_at: string | null;
}

export interface TeamTraffic {
    month: string;
    outbound_bytes: number;
    bill_so_far: number;
    currency: string;
    servers: ServerTraffic[];
}

export interface Region {
    /** City key, e.g. "frankfurt" or "new-york-new-jersey": what `allowed_cities` and server regions use. */
    id: string;
    city: string;
    country: string | null;
    continent: string | null;
    available: boolean;
    /** Monthly price per server size. A size whose price is not available right now is absent (see `unavailable_sizes`). */
    prices: Record<string, number>;
    /** Whether each listed size can be ordered right now. */
    orderable?: Record<string, boolean>;
    /** For each listed size that cannot be ordered right now: why. `price_unavailable` means the price of that size here is not available (no price is shown). */
    unavailable_sizes?: Record<string, { code: string; message: string }>;
    /** Price of the requested size here (null when it has none right now). */
    monthly_price: number | null;
    hourly_price: number | null;
    /** The exact machine you get for the requested size (and `kind`) here. */
    hardware?: Hardware | null;
    /** The same for every size sold here. */
    hardware_by_size?: Record<string, Hardware>;
    /** Autoscaling may add servers of the requested size here. */
    autoscaling: boolean;
    /**
     * Infrastructure groups a VPS in this city can join (`"1"` and `"2"`).
     * Null when the catalog is for app servers.
     */
    placement_groups?: string[] | null;
}

export interface OperatingSystem {
    id: string;
    name: string;
}

/** One update of an incident, newest first, in the language asked for. */
export interface IncidentUpdate {
    status: IncidentStatus;
    status_label: string;
    /** The sentence for this update (a fixed template in the language asked for). */
    text: string;
    /** An extra line from the operator, already in the language asked for. */
    note?: string;
    at: string;
}

/** `notice` = a provider notice (work or a fault reported in the area): shown only to teams with resources there, never mailed, never pauses orders. */
export type IncidentStatus = 'notice' | 'investigating' | 'identified' | 'monitoring' | 'resolved';

/** A customer incident: a product (and usually one city) with a problem. Names a region and a product only. */
export interface Incident {
    id: string;
    product: 'servers' | 'vps' | 'databases' | 'storage' | 'slices' | 'games';
    /** City key as in `servers.regions()`; null = every region. */
    region: string | null;
    city: string | null;
    status: IncidentStatus;
    status_label: string;
    severity: 'degraded' | 'outage';
    /** New orders, resizes and moves for this product in this region are paused. Servers and data that already exist are not affected. */
    orders_paused: boolean;
    /** True for a provider notice. */
    notice?: boolean;
    title: string;
    started_at: string;
    resolved_at: string | null;
    updates?: IncidentUpdate[];
    /** Only on `incidents.get()`: whether your team has a resource of that product in that city. */
    affects_your_team?: boolean | null;
}

export interface Regions {
    currency: string;
    size: string;
    /** Each size's smallest configuration. The machine differs by city: read `regions[].hardware`. */
    sizes: { id: string; cpu: number; ram_mb: number; disk_gb: number }[];
    regions: Region[];
    /** Version of the price book these prices come from (live pricing); absent otherwise. */
    price_version?: number;
    /** When the price book was computed (ISO 8601, UTC); compare it with the clock before trusting a cached price. */
    prices_as_of?: string | null;
    /** Present on a VPS catalog: the operating systems a new VPS can boot. */
    operating_systems?: OperatingSystem[];
}

/** One line of the account-credit ledger. */
export interface CreditEntry {
    at: string | null;
    type: string;
    description: string;
    detail?: string | null;
    amount_usd: number;
    balance_usd: number;
}

/** Balance, what has been used, and the ledger. Newest entries first. */
export interface CreditLedger {
    currency: string;
    balance_usd: number;
    owed_usd: number;
    used_month_usd: number;
    used_total_usd: number;
    added_total_usd: number;
    suspended: { since: string; delete_at: string } | null;
    entries: CreditEntry[];
    current_page: number;
    per_page: number;
    total: number;
}

/** The team's credit balance in one small answer (GET /hostwolf/billing/balance). */
export interface CreditBalance {
    currency: string;
    balance_usd: number;
    owed_usd: number;
    /** Held back from prepayment (about an hour of what the team runs now). */
    reserved_usd: number;
    /** What a new order can still use: balance minus owed minus the reserve, never below 0. */
    available_usd: number;
    suspended: boolean;
    auto_recharge: { enabled: boolean; threshold_usd: number | null };
}

/** One limit: its max and, where it is counted, what is used. `read_only` ones (servers) are not tiered. */
export interface LimitValue {
    max: number | null;
    used?: number;
    read_only?: boolean;
}

/** GET /hostwolf/limits. */
export interface Limits {
    /** 0 to 3. Goes up by itself when the rules are met; never lowered below what you run. */
    tier: number;
    tier_name: string;
    /** True while an abuse case is open: the tier stays where it is. */
    frozen: boolean;
    limits: Record<'slices' | 'workspaces' | 'volumes' | 'inflight' | 'spend_cap_day' | 'servers' | 'fleet_servers', LimitValue>;
    next_tier: { tier: number; name: string; limits: { slices: number; workspaces: number; volumes: number; inflight: number }; needs: { rule: string; met: boolean; value?: number }[] } | null;
    request_url: string;
}

export type LimitName = 'slices' | 'workspaces' | 'volumes' | 'inflight' | 'spend_cap_day' | 'classes' | 'egress';

export interface LimitRequestInput {
    limit: LimitName;
    /** The number you want, or `trusted`, `free` or `internet`. */
    requested: string | number;
    reason: string;
    useCase?: string;
}

export interface LimitRequest {
    id: string;
    limit: LimitName;
    requested: string;
    reason: string;
    use_case: string | null;
    status: 'pending' | 'approved' | 'declined';
    note: string | null;
    created_at: string;
    decided_at: string | null;
}

/** Email when estimated spend passes a threshold, and at 50, 80 and 100 percent of a budget. */
export interface SpendAlerts {
    currency: string;
    month: string;
    threshold_usd: number | null;
    budget_usd: number | null;
    /** Where alerts go. Defaults to email only. */
    channels: SpendAlertChannel[];
    sent: { level: string; amount_usd: number; emailed_at: string | null }[];
}

/** Amounts are dollar strings (`"25.00"`) or null to turn that alert off. From 0.50 to 100000. */
export interface SpendAlertsInput {
    threshold_usd?: string | null;
    budget_usd?: string | null;
    /** Omit to keep the current selection. */
    channels?: SpendAlertChannel[];
}

export type SpendAlertChannel = 'email' | 'webhook' | 'discord' | 'slack' | 'telegram';

/** This month's estimated spend. */
export interface SpendSummary {
    month: string;
    total_this_month_usd: number;
    currency?: string;
    servers?: unknown[];
    usage?: unknown[];
    [key: string]: unknown;
}

/** One server's plan as the billing summary reports it: no amounts, no hosted-page URLs. */
export interface BillingPlan {
    server_uuid: string;
    label: string;
    kind: string;
    size: string | null;
}

/**
 * The team's plans and payment status, cached for 10 minutes server-side. `degraded: true`
 * means Stripe was unreachable for some plans: then status `none` or a missing
 * `next_invoice_at` means unknown, not "no plan".
 */
export interface BillingSummary {
    plans: BillingPlan[];
    /** Soonest subscription period end (ISO 8601), or null when none is known. */
    next_invoice_at: string | null;
    status: 'past_due' | 'active' | 'trialing' | 'none';
    degraded?: true;
    /** True when the team pays from account credit: `plans` can then be empty and what it uses is in `usage`. */
    pays_from_credit?: boolean;
    credit?: { balance_usd: number; used_month_usd: number } | null;
    /** This month's estimated charges by kind that are above zero. */
    usage?: { kind: string; description: string; this_month_usd: number }[];
}

/** One lifecycle webhook delivery. */
export interface WebhookDelivery {
    id: string;
    event: string;
    status: string;
    response_code: number | null;
    attempts: number;
    created_at: string | null;
}

export interface WebhookDeliveryPage {
    data: WebhookDelivery[];
    current_page: number;
    per_page: number;
    total: number;
}

/** Event kinds of production alerts. A save must set every one. */
export const PRODUCTION_ALERT_EVENTS = [
    'app_down', 'deploy_failed', 'disk', 'memory', 'cpu', 'database', 'db_disk', 'job_failed', 'oom', 'server_unreachable', 'restarting', 'health_check',
] as const;

/** The two VPS alert kinds. On by default; a save may leave them out and they keep their value. */
export const VPS_ALERT_EVENTS = ['vps_down', 'vps_disk'] as const;

export interface ProductionAlerts {
    email: boolean;
    webhook: boolean;
    /** Shown as `https://host/***` (with `url_redacted: true`) without the `read:sensitive` ability. */
    url: string | null;
    url_redacted?: boolean;
    /** One boolean per kind, including `vps_down` and `vps_disk`. */
    events: Record<string, boolean>;
    /** The VPS disk alert fires when a VPS's root disk stays above this percent for three minutes (50 to 99, default 90). */
    vps_disk_percent?: number;
    /** The VPS-down alert fires when a VPS's agent has not reported for this many minutes (2 to 60, default 5). */
    vps_down_minutes?: number;
}

export interface ProductionAlertsInput {
    events: Record<string, boolean>;
    email: boolean;
    webhook: boolean;
    /** Required when `webhook` is true. Omit to keep the saved URL. */
    url?: string | null;
    /** 50 to 99. Omit to keep the saved level. */
    vps_disk_percent?: number;
    /** 2 to 60. Omit to keep the saved level. */
    vps_down_minutes?: number;
}

export interface PrivateNetworkMember {
    uuid: string;
    name: string;
    kind: 'app' | 'vps' | 'database';
    private_ip: string | null;
    private_hostname: string | null;
    status: 'joining' | 'ready' | 'off' | 'error';
}

export interface PrivateNetwork {
    enabled: boolean;
    network: string | null;
    servers: PrivateNetworkMember[];
}

/** Options of calls that raise the bill or overwrite data. */
export interface ConfirmOptions {
    /**
     * Must be true to go ahead. Without it nothing changes and the call throws a
     * HostwolfAppsError with code `confirm_required` and `error.quote` (the price).
     */
    confirm?: boolean;
}

export type ScalingSignal = { want: 'more' | 'less' | 'hold'; copies?: never } | { copies: number; want?: never };
export interface ScalingQueue {
    database_id: string;
    preset: 'sidekiq' | 'rq' | 'celery' | 'bullmq' | 'laravel' | 'custom';
    name: string;
    /** Laravel only: Redis key prefix. */
    prefix?: string;
    kind: 'list' | 'zset';
}
export interface AutoscalingPolicy {
    triggers?: { cpu: boolean; memory: boolean; queue: boolean; signal: boolean };
    scale_up_memory?: number;
    scale_down_memory?: number;
    queue_jobs_per_copy?: number;
    queue_database_id?: string;
    queue_library?: ScalingQueue['preset'];
    queue_name?: string;
    queue_prefix?: string | null;
    queue_kind?: ScalingQueue['kind'];
    enabled: boolean;
    /** Copies that always run (1-100). */
    min_copies: number;
    /** Most copies (1-100, ≥ min_copies). */
    max_copies: number;
    /** Monthly spending cap for autoscaled hours, in USD. */
    monthly_cap_usd: number;
    /** City keys (e.g. "nuremberg") where servers may be added; empty = anywhere near your visitors. */
    allowed_cities: string[];
    /**
     * Default true: when that region is sold out, the server is added in the closest region with the same server size (only
     * where the no-loss rule allows it; you never pay more than your own region's price). false: scaling stops instead, and
     * `status.scale_blocked` says so.
     */
    region_fallback: boolean;
    /**
     * Where `region_fallback` may add the server instead. `any` (the default, also what a policy saved before the field
     * read as): the closest allowed region. `continent` ("stay on my continent"): only regions on the same continent as
     * the sold-out one; when none has room, scaling stops and `status.scale_blocked.reason` is `no_fallback_continent`.
     * The price rule is the same for both: you never pay more than your own region's price.
     */
    region_fallback_scope: 'any' | 'continent';
    scale_up_cpu: number;
    scale_up_minutes: number;
    scale_down_cpu: number;
    scale_down_minutes: number;
    cooldown_minutes: number;
}

export interface AutoscalingCopy {
    hostname: string | null;
    /** City key of the copy, e.g. "nuremberg". */
    region: string | null;
    city?: string | null;
    autoscaled: boolean;
    state: string;
    cpu: number | null;
}

export interface AutoscalingCity {
    /** City key, e.g. "nuremberg": what `allowed_cities` takes. */
    id: string;
    city: string;
    country: string | null;
    /** Price of one server of the app's size there. */
    monthly_price: number | null;
    hourly_price: number | null;
}

/** Set while a scale-up is stopped because the region is sold out and no other region was used. */
export interface AutoscalingScaleBlocked {
    /**
     * `region_sold_out`: `region_fallback` is off. `no_fallback_region`: it is on, but no other region may be used.
     * `no_fallback_continent`: `region_fallback_scope` is `continent` and no region on that continent has room.
     */
    reason: 'region_sold_out' | 'no_fallback_region' | 'no_fallback_continent';
    /** City key of the region that is sold out, e.g. "nuremberg". */
    region: string;
    /** When autoscaling tries again (RFC 3339). */
    until: string;
}

export interface Autoscaling {
    /** False until a policy was saved; `policy` then holds the defaults. */
    configured: boolean;
    /** Why autoscaling can't be turned on right now, or null. */
    blocker: string | null;
    policy: AutoscalingPolicy;
    /** Cities `allowed_cities` may name for this app, cheapest first. */
    cities?: AutoscalingCity[];
    status: {
        unavailable: boolean;
        decision?: string;
        decided_at?: string | null;
        spend_usd?: number;
        hourly_usd?: number;
        copies?: AutoscalingCopy[];
        /** Not scaling up because the region is sold out; null when nothing blocks scaling. */
        scale_blocked?: AutoscalingScaleBlocked | null;
    } | null;
}

/** A persistent volume or file mount of an application. */
export interface Storage {
    id?: number;
    uuid: string;
    name?: string;
    mount_path: string;
    host_path?: string | null;
    fs_path?: string | null;
    content?: string | null;
    is_directory?: boolean;
    type?: 'persistent' | 'file' | string;
    [key: string]: unknown;
}

export interface StorageList {
    persistent_storages: Storage[];
    file_storages: Storage[];
}

export interface CreateStorageInput {
    type: 'persistent' | 'file';
    mount_path: string;
    /** Volume name (persistent only, required for persistent). */
    name?: string;
    /** File content (file mounts). */
    content?: string;
    is_directory?: boolean;
    fs_path?: string;
}

/** A server (Docker network) an application runs on. The primary is where it is built. */
export interface ApplicationDestination {
    uuid: string;
    name: string;
    network: string | null;
    server_uuid: string | null;
    server_id: number;
    is_primary: boolean;
}

/** A Docker network on a server; apps are attached to servers through these. */
export interface Destination {
    uuid: string;
    name: string;
    network: string;
    type?: 'standalone' | 'swarm' | string;
    server_uuid?: string;
    created_at?: string;
    updated_at?: string;
    [key: string]: unknown;
}

/** Backup schedule of an application volume (`frequency` is a cron expression or e.g. "daily"). */
export interface VolumeBackupSchedule {
    frequency: string;
    enabled?: boolean;
    /** Also upload to an S3 storage added under `/s3-storages`. */
    save_s3?: boolean;
    s3_storage_uuid?: string | null;
    disable_local_backup?: boolean;
    /** Stop the app while the volume is archived (consistent copies of files in use). */
    stop_during_backup?: boolean;
    retention_amount_locally?: number;
    retention_days_locally?: number;
    retention_max_storage_locally?: number;
    retention_amount_s3?: number;
    retention_days_s3?: number;
    retention_max_storage_s3?: number;
    /** Seconds (60-36000). */
    timeout?: number;
}

export interface VolumeBackupScheduleResult extends Required<Omit<VolumeBackupSchedule, 's3_storage_uuid'>> {
    uuid: string;
    message: string;
    storage_uuid: string;
    storage_type: 'persistent' | 'directory';
    s3_storage_uuid: string | null;
}

export interface AuditEvent {
    id: number;
    event: string;
    action: string;
    source: string;
    level: string;
    actor_name: string | null;
    resource_type: string | null;
    resource_uuid: string | null;
    resource_name: string | null;
    description: string | null;
    created_at: string;
    [key: string]: unknown;
}

export interface Message {
    message: string;
    [key: string]: unknown;
}

export type ServerResizeErrorCode = 'restart_acknowledgement_required' | 'replace_unavailable' | 'paused_confirmation_required' | 'price_changed' | 'offer_changed' | 'autoscaled_copy' | 'size_not_in_place' | 'resize_busy' | 'downsize_disk_too_full' | 'downsize_disk_unchecked';
export interface ServerResizeQuote {
    mode?: 'in_place' | 'replace' | 'hot';
    execution_mode?: 'live' | 'paused';
    from_size: string;
    to_size: string;
    /** The exact machine after the upgrade. */
    hardware?: Hardware | null;
    monthly_price_new: number;
    monthly_price_old: number;
    monthly_price_difference: number;
    downtime_estimate: string;
    disk_note: string;
    /** On an in-place upsize quote: going smaller again later is done by replacement (a short interruption is possible). Absent when it does not apply. */
    downsize_note?: string | null;
}
export interface ServerResizeOperation {
    id: string;
    from_size: string;
    to_size: string;
    monthly_price_new: number;
    monthly_price_old: number;
    status: string;
    started_at: string;
    effective_at?: string;
}

/** File storage uses S3 path-style addressing. */
export interface StorageCorsRule { allowed_origins: string[]; allowed_methods: ('GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD')[]; allowed_headers?: string[]; expose_headers?: string[]; max_age_seconds?: number }
export interface StorageBucket {
 id: string; name: string; placement: 'included' | 'own' | 'managed'; server_uuid: string | null; server_name: string; city: string | null;
 endpoint: string | null; private_endpoint: string | null; web_url: string | null; region: string; quota_gb: number; public_read: boolean; cors: StorageCorsRule[];
 status: string; status_label: string | null; suspension_reason: 'account_credit' | 'payment_overdue' | null; error_code: string | null; bytes: number; objects: number; measured_at: string | null; last_backup_at: string | null;
 backup: { bytes: number; included_bytes: number; extra_gb: number; monthly_price: number; currency: string; measured_at: string | null };
 key_count: number; tier: 'small' | 'big' | null; bucket_url: string | null; resize: StorageResize | null; final_copy_message: string | null;
 operation_id: string | null; restored_from: string | null; created_at: string | null; deleted_at: string | null; delete_after: string | null;
}
/**
 * The latest resize of a Small/Big bucket: `copy` → `hold` (the switch; writes wait briefly) →
 * `soak` (switched; for 6 hours `can_rollback` is true until `soak_until`; the bucket can be deleted meanwhile) → `done`.
 * `failed` changed nothing; `error_code` says why.
 */
export interface StorageResize { id: string | null; from_tier: 'small' | 'big' | null; to_tier: 'small' | 'big' | null; to_size_gb: number | null; phase: 'copy' | 'hold' | 'soak' | 'done' | 'failed'; can_rollback: boolean; copied_bytes: number; total_bytes: number; started_at: string | null; finished_at: string | null; soak_until: string | null; error_code: 'does_not_fit' | 'invalid_keys' | 'too_large' | 'uploads_open' | 'resize_off' | 'unpaid' | 'unavailable' | 'failed' | null }
/** Answer of `buckets.resizeStatus`: the bucket's tier and its latest resize (null when it never moved). */
export interface StorageResizeState { tier: 'small' | 'big' | null; resize: StorageResize | null }
/** This month's Small/Big usage: an ESTIMATE from plan hours and downloads; the invoice is the authority and can differ. */
export interface StorageUsage { month: string; currency: string; buckets: StorageUsageBucket[]; totals: { stored_gb: number; downloads_gb: number; month_to_date_usd: number } }
export interface StorageUsageBucket { id: string; name: string; tier: 'small' | 'big' | null; plan_gb: number | null; stored_gb: number; extra_storage_gb: number; downloads_gb: number; month_to_date_usd: number; deleted: boolean }
export interface StorageKey { id: string; bucket_id: string; name: string; access_key_id: string; permission: 'read-write' | 'read-only'; status: string; created_at: string | null; rotated_at?: string | null; deleted_at?: string | null }
/** Returned only by create/rotate. Store the secret immediately; never log it. */
export interface StorageKeySecret extends StorageKey { secret_access_key: string | null }
export interface StorageRestorePoint { id: string; kind: 'nightly' | 'manual' | 'safety' | 'final'; created_at: string; objects: number; bytes: number }
export interface StorageOperation { id: string; kind: string; status: string; step: string | null; point_id: string | null; target_bucket_id: string | null; error_code: string | null; created_at: string | null }
export interface StorageServer { server_uuid: string; kind: 'included' | 'own'; name: string; city: string | null; flag: string | null; capacity_gb: number | null; quota_used_gb: number; free_gb: number | null; available: boolean; reason: string | null }
export interface StorageInstance { id: string; kind: 'included' | 'own'; server_uuid: string; server_name: string; city: string | null; endpoint: string | null; private_endpoint: string | null; status: string; bucket_count: number; created_at: string | null }
export interface FileStorageCatalog { enabled: boolean; region: string; backup: { retention_days: number; gb_month_price: number; currency: string; allowance: string }; servers: StorageServer[]; instances: StorageInstance[]; volume_cost_per_gb: number; volume_min_gb: number }
export interface CreateStorageBucketInput { server_uuid: string; name: string; quota_gb?: number; public_read?: boolean; cors?: StorageCorsRule[]; /** The most you accept to pay per month: a higher live price is refused with 409 `price_changed`. */ max_price_monthly?: number }
export interface UpdateStorageBucketInput { quota_gb?: number; public_read?: boolean; cors?: StorageCorsRule[] }
export interface StorageConnectInput { application_uuid: string; permission?: 'read-write' | 'read-only'; private?: boolean; env_key_prefix?: string; overwrite?: boolean }
export interface StorageRestoreInput { point_id: string; target: 'new' | 'same'; name?: string; server_uuid?: string; quota_gb?: number; confirm?: boolean }

// ---- Workers and scheduled jobs ------------------------------------------------------------

/** A worker of a web app: its code and variables, its own command, no web address. */
export interface Worker {
    /** The worker's own application uuid (its deployments, logs and jobs use it). */
    uuid: string;
    /** Long name, e.g. "shop · worker". */
    name: string;
    /** Short name, unique per web app, e.g. "worker". */
    process: string;
    command: string;
    /** Copies (containers) on its server, 1-10. */
    replicas: number;
    /** Purchased server uuid (as in `servers.purchased()`). */
    server_uuid: string | null;
    server_name: string | null;
    city: string | null;
    /** running, exited, restarting, starting or degraded. */
    status: string;
    last_deployment: { uuid: string; status: string; finished_at: string | null } | null;
    created_at: string;
    [key: string]: unknown;
}

/** `workers.list`: the workers, the release command and the web start command. */
export interface WorkerList {
    data: Worker[];
    /** Runs once per deploy in a new container of the new version, before it starts. */
    release_command: string | null;
    /** Web start command (null for Dockerfile and image apps, which use their CMD). */
    start_command: string | null;
}

export interface WorkerCreateInput {
    /** Lowercase letters, numbers and dashes, starting with a letter (max 30). Not web or release. */
    name: string;
    command: string;
    /** Purchased app server uuid (default: the web app's server). */
    server_uuid?: string;
    /** 1-10, default 1. */
    replicas?: number;
}

/** A scheduled job (cron) of an app or a worker. */
export interface ScheduledJob {
    uuid: string;
    name: string;
    /** Hidden for tokens without read:sensitive. */
    command?: string;
    /** 5-field cron expression or hourly/daily/weekly/monthly/yearly. */
    frequency: string;
    container?: string | null;
    /** Seconds. */
    timeout: number;
    /** IANA timezone the schedule is read in; null = UTC. */
    timezone: string | null;
    enabled: boolean;
    created_at?: string;
    updated_at?: string;
    [key: string]: unknown;
}

export interface ScheduledJobInput {
    name: string;
    command: string;
    frequency: string;
    /** IANA timezone, e.g. Europe/Berlin; null or empty = UTC. */
    timezone?: string | null;
    /** Seconds (default 300, at most 36000). */
    timeout?: number;
    enabled?: boolean;
}

/** One run of a scheduled job. `message` is its output (hidden without read:sensitive). */
export interface ScheduledJobExecution {
    uuid: string;
    status: 'success' | 'failed' | 'running' | (string & {});
    message?: string | null;
    retry_count?: number;
    /** Seconds. */
    duration: number | null;
    started_at: string | null;
    finished_at: string | null;
    created_at?: string;
    updated_at?: string;
    [key: string]: unknown;
}

// ---- Custom domains on the Hostwolf edge ------------------------------------------------

/** A DNS record to add at your DNS provider for a custom domain. */
export interface CustomDomainDnsRecord {
    type: 'CNAME' | 'TXT' | 'A' | 'AAAA' | (string & {});
    name: string;
    value: string;
    /** false for an optional record, e.g. the verification TXT of a domain served directly. */
    required: boolean;
    /** routing (the CNAME that points traffic at the app), verification (the TXT that proves you own the domain), ownership (older name of the optional TXT) or certificate (TXT, required when present). */
    purpose?: 'routing' | 'verification' | 'ownership' | 'certificate' | (string & {});
}

/** The TXT record that proves you own a domain (`_hostwolf-challenge.<domain>`). */
export interface CustomDomainVerificationRecord {
    type: 'TXT' | (string & {});
    name: string;
    value: string;
    required: boolean;
    purpose?: 'verification' | (string & {});
}

/** A custom domain of an app. */
export interface CustomDomain {
    /** Host name without scheme, e.g. "www.shop.com". */
    domain: string;
    /** true: served through the Hostwolf edge (TLS, caching, protection); false: directly from the server. */
    edge: boolean;
    /** `pending_verification`: add the TXT record in `verification_record` first; the domain does not go live and is released after 7 days without it. */
    status: 'creating' | 'pending_verification' | 'pending_dns' | 'issuing_certificate' | 'origin_pending' | 'active' | 'error' | 'direct' | (string & {});
    /** server, or nearest_city when the app runs in several cities. */
    routing: 'server' | 'nearest_city' | (string & {});
    /** A root domain: your DNS provider must support CNAME flattening (ALIAS/ANAME), otherwise use www and redirect the root. */
    apex: boolean;
    tls: 'active' | 'pending' | (string & {});
    /** true once the ownership TXT record was seen (domains added before verification existed are verified). */
    verified?: boolean;
    /** The TXT record still to add; null once verified. */
    verification_record?: CustomDomainVerificationRecord | null;
    /** For an unverified domain the TXT verification record comes first. */
    dns_records: CustomDomainDnsRecord[];
    cache?: { static_files: boolean; respects_cache_control: boolean; last_purged_at: string | null };
    /** What this domain costs a month. */
    monthly_price: number;
    error: string | null;
    checked_at: string | null;
    /** On add: the app must be deployed or restarted for the domain to reach it. */
    restart_required?: boolean;
    [key: string]: unknown;
}

/** Paging for lists that return a plain array: up to 200 per page, whole list by default. */
export interface PageOptions {
    /** 1 to 200 (default 200). */
    perPage?: number;
    /** From 1. */
    page?: number;
}

export interface AddCustomDomainInput {
    /** e.g. "www.shop.com" (a scheme and trailing slash are removed). */
    domain: string;
    /** Default true: through the Hostwolf edge. false: served directly from the server. */
    edge?: boolean;
}

/** A one-off command, executed in a fresh container of the deployed image. */
export interface CommandRun {
    uuid: string;
    user_id: number | null;
    command: { shell: string } | { argv: string[] };
    status: 'queued' | 'running' | 'success' | 'failed' | 'timed_out';
    exit_code: number | null;
    output: string;
    truncated: boolean;
    timeout: number;
    started_at: string | null;
    finished_at: string | null;
}

/** A durable app-server power operation; stopped servers keep their full price. */
export interface ServerPowerOperation {
    id: string;
    action: 'restart' | 'stop' | 'start';
    status: 'requested' | 'draining' | 'drained' | 'preparing' | 'acting' | 'recovering' | 'complete' | 'failed';
    started_at: string;
}
export interface ServerPowerConfirmation {
    confirm_required: true;
    action: 'restart' | 'stop' | 'start';
    message: string;
}

/** Newest first. IDs are opaque: pass safety-/deleted- prefixes unchanged when restoring. */
export interface ManagedDatabaseRestorePoint {
    id: string;
    kind: string;
    created_at: string;
    version?: string;
}

// ---- Slices ----------------------------------------------------------------------

/** A size name; its API name (`0.5x512`, `1x512`, `1x1024`, `2x2048`, `2x4096`) is accepted too. `GET /hostwolf/slices/sizes` lists them with CPU, RAM, disk and price. */
export type SliceSize = 'small' | 'compact' | 'medium' | 'large' | 'xlarge';
export type SliceState = 'starting' | 'running' | 'stopped' | 'suspended' | 'deleting' | 'deleted' | 'failed';
/** Why a command ended: `exit` (it ended itself, read `exit_code`), `timeout` (its own `timeout_s` ran out: `exit_code` is absent), `oom`, `killed` or `error`. */
export type SliceExecReason = 'exit' | 'timeout' | 'oom' | 'killed' | 'error';
/** The open abuse case of a slice. */
export interface SliceAbuseState {
    /** `open` (the slice runs until `deadline`), `expiring` or `action` (Hostwolf cut the network or stopped the slice). */
    state: string;
    /** `network_cut` (no internet for a while, the slice keeps running) or `stop` (stopped at the deadline). */
    action?: string | null;
    case_id: string;
    deadline?: string | null;
}
/**
 * One text frame of a streamed command (the WebSocket opened from `slices.ticket()`): `started`, then `stdout` / `stderr` data, then ONE `exit` frame per command:
 * a ticket for one command (`exec:<id>`, or a connection whose first frame is `start`) ends after that `exit`; the default `exec` ticket follows every command of the
 * slice, puts the command's `exec_id` on each frame and stays open after an `exit` until you close it. `reason` says why it ended and `exit_code` is absent when `reason` is `timeout` (the command's own `timeout_s` ran out and the program was killed).
 */
export type SliceExecFrame =
    | { type: 'started'; [k: string]: unknown }
    | { type: 'stdout' | 'stderr'; data?: string; seq?: number; [k: string]: unknown }
    | { type: 'exit'; reason: SliceExecReason | string; exit_code?: number; duration_ms?: number; [k: string]: unknown }
    | { type: 'error'; error?: string; message?: string; [k: string]: unknown };
/** `off` (default), `allowlist` (with `hosts`) or `internet`, limited to the modes granted to your team. */
export type SliceEgressMode = 'off' | 'allowlist' | 'internet';
export interface SliceSizeInfo { id: SliceSize | string; vcpu: number; ram_mib: number; disk_gb: number; price_monthly: number; price_hourly: number; currency: string;
    /** The least your team pays a month while any slice is running (prorated by the hour): filled in from the sizes answer. */
    team_minimum_monthly?: number; team_minimum_hourly?: number }
/** The sizes with the team minimum: while your team has any slice running it pays at least `team_minimum_monthly` a month, prorated by the hour; more slices share it. */
export interface SlicePricing {
    sizes: SliceSizeInfo[];
    /** USD per started build minute: exactly what a build is charged per minute. */
    build_minute_price?: number;
    /** USD per GiB-month of image storage (whole GiB, billed by the hour). */
    image_gib_month_price?: number;
    team_minimum_monthly: number;
    team_minimum_hourly: number;
    /** The lowest real monthly cost of running one slice: the larger of the smallest size and the team minimum. */
    from_monthly: number;
    /** Ready-made customer text, "Slices: from $X/month. While you have any slice running you pay at least ...". */
    pricing_note: string;
}
/** A catalog image (`kind: 'catalog'`) or one of your own (`kind: 'own'`, id `img_...`). */
export interface SliceImage {
    id: string;
    name?: string;
    kind?: 'catalog' | 'own' | string;
    /** Own images: what the image counts against your image storage, once known. */
    size_bytes?: number;
    /** Own images: how many of your slices run from it now. Apps are counted apart, in `used_by_apps`. */
    used_by?: number;
    /** Own images: how many apps run from it now. The image cannot be deleted while any slice or app uses it. */
    used_by_apps?: number;
    /** Own images: the last time a slice was created from it (recorded at most once an hour); absent until one was. */
    last_used_at?: string;
}
/** Your image storage as the quota counts it (the numbers the `image_quota` refusal reports: an image counted once, failed imports not counted). */
export interface SliceImageStorage { quota_bytes: number; used_bytes: number }
/** `GET /hostwolf/slices/images`: the images and your image storage. `summary` is `null` when it cannot be read (never an estimate); `workspaces` has the same two numbers per workspace (the quota is per workspace). */
export interface SliceImageList { images: SliceImage[]; summary: SliceImageStorage | null; workspaces: Record<string, SliceImageStorage> }
/** The price that follows a price-change notice: present from the moment the notice email is sent. The amount can be lowered, never raised, afterwards. */
export interface PriceNext { amount: number; effective_at: string; kind: 'payg_increase' | 'renewal' | string; unit: string; notice_sent_at: string }
/** `price_locked` is the price you are locked at (in the unit of `price_next.unit`), `price_next` the announced change or `null`. */
export interface PriceLockView { price_locked: number | null; price_next: PriceNext | null }
export interface SlicePrice extends PriceLockView { monthly_price: number; hourly_price: number; currency: string }
export interface SliceEndpoint { port: number; url: string; route_token?: string; access_token?: string }
/** What the public route of an exposed port enforces for a slice. Over a limit it answers `exceeded.status` with `Retry-After: exceeded.retry_after_s`. There is no request counter. */
export interface SliceIngress {
    limits: {
        requests_per_second: number;
        burst: number;
        concurrent_requests: number;
        per_client: { requests_per_second: number; requests_per_second_all_slices: number; concurrent_requests_all_slices: number };
        exceeded: { status: number; retry_after_s: number };
    };
}
/** Who holds a volume: `attached` (a slice has it mounted), `releasing` (its slice is gone; being detached, free shortly) or `free`. `since` is when it entered that state. */
export interface SliceVolumeLease { state: 'attached' | 'releasing' | 'free'; slice_id: string | null; since: string | null }
export interface SliceVolumeMount { id: string; path: string }
export interface Slice {
    id: string;
    name: string | null;
    state: SliceState;
    size: SliceSize | string;
    workspace?: string;
    class?: string;
    /** A durable slice stays up until deleted and restarts after a failure; a short-lived one ends at `expires_at`. */
    durable?: boolean;
    expires_at?: string | null;
    /** When the daily egress cap expires, if network access is blocked. */
    egress_capped_until?: string | null;
    /** Why and when it ended. `exit_code` is absent when `reason` is `timeout`. */
    exit?: { reason: SliceExecReason | string; exit_code?: number; at?: string } | null;
    /** What this slice has been charged so far, as billed (read-only; USD micros: one US dollar is 1,000,000 micros). 0 before the first accrual. */
    charged_micros?: number;
    /** The same as `charged_micros`, a string with 6 decimals (`"0.004124"`). */
    charged_usd?: string;
    /** Only on a slice with an open abuse case: what Hostwolf will do and by when (answer it with `abuse.ack`). */
    abuse?: SliceAbuseState | null;
    vcpu: number;
    ram_mib: number;
    /** A hard quota (writes past it fail); wiped when the slice is deleted. */
    disk_gb: number;
    image: string | null;
    created_at: string | null;
    /** Billing starts here. */
    started_at: string | null;
    /** Set once deleted: billing stops here. */
    ended_at: string | null;
    endpoints: SliceEndpoint[];
    /** Only on a slice that exposes a port. */
    ingress?: SliceIngress;
    volumes: SliceVolumeMount[];
    labels?: Record<string, string>;
    price: SlicePrice;
}
export interface SliceFileInput { path: string; content_b64?: string; url?: string; sha256?: string; mode?: string }
export interface CreateSliceInput {
    name?: string;
    size: SliceSize | string;
    /** A catalog image or the id (`img_...`) of an image of your own. */
    image: string;
    cmd?: string[];
    env?: Record<string, string>;
    labels?: Record<string, string>;
    volumes?: SliceVolumeMount[];
    expose?: { port: number; protocol?: 'http' }[];
    /** Splits a team into separate groups of slices (default `default`). */
    workspace?: string;
    /** The pool: `standard` unless your team was granted others. */
    class?: 'standard' | 'free' | 'trusted' | 'build' | string;
    /** `false` with `timeout_s` makes a short-lived slice. */
    durable?: boolean;
    cwd?: string;
    timeout_s?: number;
    idle_timeout_s?: number;
    orphan_after_s?: number;
    retain_s?: number;
    /** How long the create may wait for a machine before it answers `starting`. */
    max_wait_ms?: number;
    files?: SliceFileInput[];
    egress?: { mode: SliceEgressMode; hosts?: string[] };
    log?: { max_bytes?: number; rate_bytes_s?: number };
    /** The monthly price you saw: a higher price is refused before anything starts. */
    expected_monthly_price?: number;
    /** The most you accept to pay per month for this call (the quote's monthly total). A higher live price is refused with 409 `price_changed` before anything is created or charged. `expected_monthly_price` is the older name (it answers 422). */
    max_price_monthly?: number;
}
export interface ListSlicesQuery {
    workspace?: string;
    state?: 'starting' | 'running' | 'stopped' | 'deleted' | 'failed';
    /** Every label must match. */
    labels?: Record<string, string>;
    include_deleted?: boolean;
    cursor?: string;
    limit?: number;
}
export interface SliceListPage { data: Slice[]; next_cursor: string | null }
export interface SliceExecInput { cmd: string[]; cwd?: string; env?: Record<string, string>; /** At most 3600. */ timeout_s?: number; stdin?: string; /** `false` answers at once (state `running`). Default `true`: waits up to about 30 seconds. */ wait?: boolean; max_output_bytes?: number }
/**
 * A command: `running` until it ends, then `exited` with `reason` (`exit`, `timeout`, `oom`, `killed` or `error`) and, unless `reason` is `timeout`, `exit_code`.
 * When the command's own `timeout_s` ran out `reason` is `timeout`, `exit_code` is absent (not 0, not null) and the program was killed.
 */
export interface SliceExec {
    id: string;
    state: 'running' | 'exited';
    exit_code?: number | null;
    reason?: SliceExecReason | string;
    stdout?: string;
    stderr?: string;
    stdout_b64?: string;
    stderr_b64?: string;
    truncated?: boolean;
    duration_ms?: number;
}
/** @deprecated Use `SliceExec`. */
export type SliceExecResult = SliceExec;
export type SliceSignal = 'TERM' | 'KILL' | 'INT' | 'HUP';
export interface SliceLogEntry { seq: number; stream: 'stdout' | 'stderr' | string; data_b64: string; at?: string }
/** A page of output: read on with `since: next_seq` until `eof`. */
export interface SliceLogPage { entries: SliceLogEntry[]; next_seq: number; eof: boolean; truncated?: boolean }
export interface SliceFileEntry { name?: string; path?: string; type?: string; size?: number; [key: string]: unknown }
export interface SliceFileBatchItem { path: string; error?: string; message?: string; [key: string]: unknown }
export interface SliceImportResult { imported: SliceFileBatchItem[]; failed: SliceFileBatchItem[] }
export interface SliceExportResult { uploaded: SliceFileBatchItem[]; failed: SliceFileBatchItem[] }
/** `purpose`: `exec` (all commands of the slice, default), `exec:<exec id>` (one command) or `logs`. */
export interface SliceTicket { ticket: string; /** The WebSocket to open right away: valid for about a minute and one connection. */ url: string; expires_at: string }
export interface SliceEvent { id: string; type: string; seq?: number; at?: string; data?: Record<string, unknown> }
export interface SliceEventPage { events: SliceEvent[]; next_cursor: string }
export interface SliceEventsQuery { after?: string | number; limit?: number; /** Event types, e.g. `['usage', 'slice.started']`. */ types?: string[] }
/** What the invoice holds for the range, in USD micros (one US dollar is 1,000,000 micros). */
export interface SliceCharges {
    currency: string; unit: string; total_micros: number;
    workspaces: { workspace: string; slice: number; slice_volume: number; slice_image: number; slice_build: number; total_micros: number }[];
    team: { slice_minimum: number; slice_egress: number; total_micros: number };
    /** Slices (and the volumes held with them) that are held, not billed: nothing is charged for them from `since` on (`micros` is always 0). */
    held?: { slice_id?: string; volume_id?: string; workspace: string; since: string; micros: number }[];
    /** What each slice that has a ledger line in the range has been charged (the slice's compute only: volumes, images, builds, the team minimum and egress have their own lines above). */
    slices?: SliceCharge[];
}
/** One slice's compute charge in the range: the same figure the slice object carries as `charged_micros` / `charged_usd` for its whole life. */
export interface SliceCharge { slice_id: string; workspace: string; charged_micros: number; charged_usd: string }
/** `groups[].micros` are the engine's metering units, not dollars: use `charges` for money. */
export interface SliceUsageSummary { from: string; to: string; group_by: string; groups: { workspace: string; billable_ms: number; events: number; micros?: number }[]; charges?: SliceCharges }
export type TeamEventType = 'price.notice' | 'price.notice_withdrawn' | 'price.applied' | 'slice.abuse_suspected' | 'slice.abuse_action' | 'slice.abuse_cleared' | 'team.abuse_review';
export interface TeamEvent {
    id: string; type: TeamEventType | string; created_at: string;
    data: { team_id: number; resource: { type: string; id: string; name: string | null }; old_price: number; new_price: number; unit: string; effective_at: string; kind: string };
}
export interface TeamEventPage { data: TeamEvent[]; next_cursor: string | null }
export interface SliceImageRecord {
    id: string;
    name?: string;
    digest?: string;
    state: 'importing' | 'ready' | 'failed';
    error?: string;
    /** What the image counts against your image storage, once known. */
    size_bytes?: number;
    /** How many of your slices run from it now. */
    used_by?: number;
    /** How many apps run from it now. */
    used_by_apps?: number;
    /** The last time a slice was created from it; absent until one was. */
    last_used_at?: string;
    labels?: Record<string, string>;
    created_at?: string;
}
export interface ImportSliceImageInput { source: string; workspace?: string; pull_auth?: { username: string; password: string }; labels?: Record<string, string> }
export interface SliceBuild {
    id: string;
    status: 'running' | 'succeeded' | 'failed' | 'timeout' | 'cancelled';
    image_id?: string | null;
    image_ref?: string | null;
    digest?: string | null;
    error?: string | null;
    labels?: Record<string, string> | null;
    created_at?: string;
    ended_at?: string | null;
}
export interface StartSliceBuildInput {
    context: { url?: string; git?: { url: string; ref?: string; path?: string } };
    image_ref?: string;
    dockerfile_path?: string;
    timeout_s?: number;
    egress?: { mode: SliceEgressMode; hosts?: string[] };
    labels?: Record<string, string>;
    workspace?: string;
}
export interface SliceLimits {
    workspace?: string;
    max_concurrent?: number;
    max_cpu_millis?: number;
    max_size?: SliceSize;
    classes?: string[];
    egress_modes?: SliceEgressMode[];
    egress_allowed_hosts?: string[];
    creates_per_s?: number;
    execs_per_s?: number;
    max_volumes?: number;
    volume_quota_gib?: number;
    image_quota_gib?: number;
    max_spend_usd_per_day?: number | null;
    team_max_spend_usd_per_day?: number | null;
}
/** One workspace of the team with what it holds (`slices.workspaces.list`). */
export interface SliceWorkspace {
    workspace: string;
    slices_running: number;
    slices_total: number;
    volumes: number;
    volume_gib: number;
    images: number;
    image_bytes: number;
    created_at: string | null;
    /** The limits you set on it; `null` until you set some. */
    limits: SliceLimits | null;
}
export interface SliceWorkspacePage {
    data: SliceWorkspace[];
    next_cursor: string | null;
}
/** What putLimits takes: only the fields to change; `null` resets a field to the team default (or clears an optional limit and the spend cap). */
export type SliceLimitsChange = { [K in keyof Omit<SliceLimits, 'workspace' | 'team_max_spend_usd_per_day'>]?: SliceLimits[K] | null };
export interface SliceVolume {
    fast_writes: boolean;
    fast_writes_pending?: boolean;
    fast_writes_note?: string;
    /** Present while a volume grown while attached has not reached the running slice yet: the new size shows inside the slice the next time it starts. */
    size_pending?: boolean;
    size_note?: string;
    fastWrites: boolean;
    fastWritesPending?: boolean;
    fastWritesNote?: string;
    id: string;
    name: string | null;
    size_gb: number;
    state: 'ready' | 'attached' | 'deleted';
    attached_to: string | null;
    lease: SliceVolumeLease;
    created_at: string | null;
    removed_at: string | null;
    price: { monthly_price: number; hourly_price: number; gib_month_price: number; currency: string };
}
/** What growing a slice volume would cost: the extra GiB only (from `growQuote`). */
export interface SliceVolumeGrowQuote {
    size_gb: number;
    monthly_price: number;
    hourly_price: number;
    currency?: string;
    message?: string;
    [key: string]: unknown;
}
export interface CreateSliceVolumeInput { /** Files written in the last few seconds can be lost if the server crashes; best for build caches and dependencies. */ fastWrites?: boolean; name?: string; size_gb: number; workspace?: string; expected_monthly_price?: number; /** The most you accept to pay per month: a higher live price is refused with 409 `price_changed` before anything is created. */ max_price_monthly?: number }
export interface SliceMutationOptions extends ConfirmOptions {
    /** 8-64 letters, digits or dashes; generated when left out. Reuse it on retries. */
    idempotencyKey?: string;
}
export interface SliceStartingOptions extends SliceMutationOptions {
    /**
     * The first start can take a few minutes while a machine is made ready (the API answers `starting`); also used by startBuild and importImage.
     * The call repeats the same request (same key) for up to this many ms. Default 600000; 0 throws at once.
     */
    waitMs?: number;
}
/** Slice create waits the same way as builds and image imports. */
export type SliceCreateOptions = SliceStartingOptions;

/** Team email event preferences. Omitted fields retain their current value on update. */
export interface EmailNotificationPreferences {
    deployment_success_email_notifications?: boolean;
    deployment_failure_email_notifications?: boolean;
    status_change_email_notifications?: boolean;
    restart_limit_reached_email_notifications?: boolean;
    backup_success_email_notifications?: boolean;
    backup_failure_email_notifications?: boolean;
    scheduled_task_success_email_notifications?: boolean;
    scheduled_task_failure_email_notifications?: boolean;
    server_disk_usage_email_notifications?: boolean;
    server_reachable_email_notifications?: boolean;
    server_unreachable_email_notifications?: boolean;
    server_patch_email_notifications?: boolean;
    autoscaling_region_fallback_email_notifications?: boolean;
}

/** A checkout link; payment is completed by opening url. */
export interface CreditTopUp {
    url: string;
    session_id: string;
    amount_cents: number;
    expires_at: string | null;
    min_cents: number;
    max_cents: number;
}

export interface BillingInvoice {
    id: string;
    number: string | null;
    status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible';
    created_at: string;
    amount_usd: number;
    currency: 'USD';
    description: string | null;
    kind: 'invoice' | 'credit_top_up';
    hosted_url: string | null;
    pdf_url: string | null;
}

export interface BillingInvoicePage {
    invoices: BillingInvoice[];
    has_more: boolean;
    next_cursor: string | null;
}

/** One point of an app or app-server history chart: [time in milliseconds, value]. */
export type MetricSample = [number, number];

/** What `include` asks of a metrics read: the server's disk, and (an application only) its network and storage history. */
export const METRICS_INCLUDES = ['disk', 'network', 'storage'] as const;
export type MetricsInclude = (typeof METRICS_INCLUDES)[number];

/**
 * CPU and memory history of an app server (`minutes` 1-1440, default 10).
 * With `include: 'disk'` the disk fields are set: an alert opens above `disk_alert_percent`
 * and a new deploy is refused above `disk_deploy_guard_percent`.
 */
export interface ServerMetrics {
    cpu: MetricSample[] | null;
    memory: MetricSample[] | null;
    cpu_avg: number | null;
    memory_avg: number | null;
    /** Disk use, percent, over the same window. Set when `include` is `disk`. */
    disk?: MetricSample[] | null;
    /** Average disk use, percent. Set when `include` is `disk`. */
    disk_avg?: number | null;
    /** An alert opens above this percent. Set when `include` is `disk`. */
    disk_alert_percent?: number;
    /** A new deploy is refused above this percent. Set when `include` is `disk`. */
    disk_deploy_guard_percent?: number;
    [key: string]: unknown;
}

/**
 * CPU and memory history of an app (`GET /applications/{uuid}/metrics`): everything `ServerMetrics` has, plus,
 * with `include: 'network'` and `include: 'storage'`, what the metrics agent on the app's server records next to
 * CPU and memory. A series is `null` when the agent on that server does not record it yet (it updates on its own;
 * the history starts after that) and `[]` when it records it but has no sample in the window.
 */
export interface ApplicationMetrics extends ServerMetrics {
    /** Bytes per second received by the app's containers, [ms, bytes/s]. Set when `include` is `network`. */
    network_rx?: MetricSample[] | null;
    /** Bytes per second sent by the app's containers. Set when `include` is `network`. */
    network_tx?: MetricSample[] | null;
    /** Mean of `network_rx` over the window, bytes/s; null for no sample. Set when `include` is `network`. */
    network_rx_avg?: number | null;
    /** Mean of `network_tx` over the window, bytes/s; null for no sample. Set when `include` is `network`. */
    network_tx_avg?: number | null;
    /** What the containers wrote to their own filesystem layer, bytes, [ms, bytes]. Set when `include` is `storage`. */
    storage_writable_layer?: MetricSample[] | null;
    /** The size of the containers' named volumes, bytes. Set when `include` is `storage`. */
    storage_volumes?: MetricSample[] | null;
    /** The newest `storage_writable_layer` sample, bytes; null for no sample. Set when `include` is `storage`. */
    storage_writable_layer_last?: number | null;
    /** The newest `storage_volumes` sample, bytes; null for no sample. Set when `include` is `storage`. */
    storage_volumes_last?: number | null;
}

/**
 * Live use of an app, read from its own server when asked.
 * Network and disk totals count since each container started.
 * `writable_layer_bytes` is what the containers wrote to their own layer.
 */
export interface ApplicationUsage {
    application_uuid: string;
    server_uuid: string;
    containers: number;
    network_rx_bytes: number;
    network_tx_bytes: number;
    disk_read_bytes: number;
    disk_write_bytes: number;
    writable_layer_bytes: number;
    /** When these values were read (ISO 8601). */
    read_at: string;
}

/** One kept log line. */
export interface ApplicationArchivedLog {
    timestamp: string;
    message: string;
    container: string;
}

/**
 * Logs an app keeps on a Hostwolf app server: 7 days, at most 100 lines.
 * `truncated` is true when more lines matched and the list was cut.
 */
export interface ApplicationArchivedLogs {
    application_uuid: string;
    server_uuid: string;
    retention_days: number;
    truncated: boolean;
    logs: ApplicationArchivedLog[];
}

/** A pull-request preview deployment of an application. */
export interface PreviewDeployment { pull_request_id: number; status?: string; fqdn?: string | null; [key: string]: unknown }
export interface ApplicationTag { uuid?: string; name: string; [key: string]: unknown }
export interface GithubAppSummary { id: number; uuid?: string; name?: string; [key: string]: unknown }

// ---- Account data export ----------------------------------------------------------------

/** What an export holds: `user` the account's own data (profile, memberships, sessions, token metadata, its audit entries), `team` the token's team (members, resources without secret values, billing, usage, audit log; team owners only). */
export type AccountExportScope = 'user' | 'team';

/** `queued` and `running` while the ZIP is built, `ready` while it can be downloaded, `failed`, or `expired` 7 days after the request. */
export type AccountExportStatus = 'queued' | 'running' | 'ready' | 'failed' | 'expired';

/** An account data export: a ZIP of JSON and CSV files, never a secret value. */
export interface AccountExport {
    id: string;
    scope: AccountExportScope;
    /** The exported team (scope `team`), else null. */
    team_id: number | null;
    status: AccountExportStatus;
    created_at: string;
    /** The request time plus 7 days: the link and the ZIP are removed after it. */
    expires_at: string;
    /** The size of the ZIP; null until ready. */
    size_bytes: number | null;
    /** A signed link that works without a token until `expires_at`; only while `ready`. */
    download_url: string | null;
    /** Why it failed; only when `failed`. */
    error: string | null;
    [key: string]: unknown;
}
