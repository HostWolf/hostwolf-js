import { HttpClient, type HostwolfAppsOptions } from './http.js';
import * as R from './resources.js';
import type { Deployment } from './types.js';

/**
 * Client for the Hostwolf Apps API.
 *
 * ```ts
 * const hw = new HostwolfApps({ token: process.env.HOSTWOLF_APPS_TOKEN! });
 * const apps = await hw.applications.list();
 * ```
 */
export class HostwolfApps {
    readonly http: HttpClient;
    readonly teams: R.TeamsResource;
    readonly projects: R.ProjectsResource;
    readonly applications: R.ApplicationsResource;
    readonly githubApps: R.GithubAppsResource;
    readonly deployments: R.DeploymentsResource;
    readonly servers: R.ServersResource;
    readonly databases: R.ManagedDatabasesResource;
    readonly autoscaling: R.AutoscalingResource;
    readonly notifications: R.NotificationsResource;
    /** Background workers of an app and its release command. */
    readonly workers: R.WorkersResource;
    /** Scheduled jobs (cron) of an app or a worker. */
    readonly jobs: R.JobsResource;
    readonly runs: R.RunsResource;
    /** Custom domains of an app on the Hostwolf edge (or served directly). */
    readonly customDomains: R.CustomDomainsResource;
    readonly volumes: R.VolumesResource;
    /** VPS snapshots, automatic backups, and power or rebuild actions. */
    readonly vps: R.VpsResource;
    /** The team's saved SSH keys, to pick when ordering a VPS or adding a key to one. */
    readonly sshKeys: R.SshKeysResource;
    /** Team lifecycle webhook for server, abuse and credit events. */
    readonly webhooks: R.WebhooksResource;
    /** Account data exports: a ZIP of JSON and CSV files with your account's or your team's data. */
    readonly accountExports: R.AccountExportsResource;
    /** Abuse reports matched to this team's servers. */
    readonly abuseCases: R.AbuseCasesResource;
    /** The same resource as `abuseCases`: `abuse.list()`, `abuse.get()`, `abuse.ack()`. */
    readonly abuse: R.AbuseCasesResource;
    readonly limits: R.LimitsResource;
    /** Account credit, spending alerts, auto-recharge and the billing page. */
    readonly billing: R.BillingResource;
    /** Customer incidents (what is wrong, where, and whether new orders are paused). */
    readonly incidents: R.IncidentsResource;
    /** Production alerts. 404 when they are turned off for this team. */
    readonly alerts: R.AlertsResource;
    /** Private network between the team's own servers. */
    readonly privateNetwork: R.PrivateNetworkResource;
    readonly storage: R.FileStorageResource;
    /** Slices: small always-on container machines billed by the hour, and their persistent volumes. */
    readonly slices: R.SlicesResource;
    readonly system: R.SystemResource;

    constructor(options: HostwolfAppsOptions) {
        this.http = new HttpClient(options);
        this.teams = new R.TeamsResource(this.http);
        this.projects = new R.ProjectsResource(this.http);
        this.applications = new R.ApplicationsResource(this.http);
        this.githubApps = new R.GithubAppsResource(this.http);
        this.deployments = new R.DeploymentsResource(this.http);
        this.servers = new R.ServersResource(this.http);
        this.databases = new R.ManagedDatabasesResource(this.http);
        this.autoscaling = new R.AutoscalingResource(this.http);
        this.notifications = new R.NotificationsResource(this.http);
        this.workers = new R.WorkersResource(this.http);
        this.jobs = new R.JobsResource(this.http);
        this.runs = new R.RunsResource(this.http);
        this.customDomains = new R.CustomDomainsResource(this.http);
        this.volumes = new R.VolumesResource(this.http);
        this.vps = new R.VpsResource(this.http);
        this.sshKeys = new R.SshKeysResource(this.http);
        this.webhooks = new R.WebhooksResource(this.http);
        this.accountExports = new R.AccountExportsResource(this.http);
        this.abuseCases = new R.AbuseCasesResource(this.http);
        this.abuse = this.abuseCases;
        this.limits = new R.LimitsResource(this.http);
        this.billing = new R.BillingResource(this.http);
        this.incidents = new R.IncidentsResource(this.http);
        this.alerts = new R.AlertsResource(this.http);
        this.privateNetwork = new R.PrivateNetworkResource(this.http);
        this.storage = new R.FileStorageResource(this.http);
        this.slices = new R.SlicesResource(this.http);
        this.system = new R.SystemResource(this.http);
    }

    /**
     * Deploy an application and wait until the deployment finishes.
     * Throws (code `deployment_failed`) with the last log lines if it fails.
     */
    async deployAndWait(applicationUuid: string, opts: { force?: boolean } & R.WaitForDeploymentOptions = {}): Promise<Deployment> {
        const { force, ...wait } = opts;
        const queued = await this.applications.deploy(applicationUuid, { force });
        if (!queued?.deployment_uuid) throw new Error(queued?.message || 'The deployment was not queued.');
        return this.deployments.wait(queued.deployment_uuid, wait);
    }

    /** Shorthand for `deployments.wait`. */
    waitForDeployment(deploymentUuid: string, opts?: R.WaitForDeploymentOptions): Promise<Deployment> {
        return this.deployments.wait(deploymentUuid, opts);
    }
}

export default HostwolfApps;
export { CapacityError, HostwolfAppsError } from './errors.js';
export { HttpClient, collect, paginateOffset, SDK_VERSION, DEFAULT_BASE_URL, type HostwolfAppsOptions, type Page, type RequestOptions } from './http.js';
export * from './resources.js';
export type * from './types.js';
export { METRICS_INCLUDES, PRODUCTION_ALERT_EVENTS, VPS_ALERT_EVENTS } from './types.js';
