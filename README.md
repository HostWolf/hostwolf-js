<p align="center">
  <a href="https://hostwolf.net"><img src="https://raw.githubusercontent.com/HostWolf/hostwolf-js/main/.github/logo.png" alt="Hostwolf" width="120"></a>
</p>

<p align="center"><strong>The official TypeScript SDK for Hostwolf.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@hostwolf/sdk"><img src="https://img.shields.io/npm/v/@hostwolf/sdk.svg" alt="npm"></a>
  <a href="https://github.com/HostWolf/hostwolf-js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

`@hostwolf/sdk` is a typed client for the [Hostwolf](https://hostwolf.net) API: projects, apps, deployments and logs, environment variables, managed databases, storage volumes, autoscaling and more. It works in Node 18+, Bun and Deno and has no runtime dependencies.

## Install

```sh
npm install @hostwolf/sdk
```

pnpm, yarn and bun work the same way.

## Quick start

Create an API token in the console under [Keys & Tokens → API tokens](https://console.hostwolf.net/security/api-tokens), then:

```ts
import { HostwolfApps } from '@hostwolf/sdk';

const hw = new HostwolfApps({ token: process.env.HOSTWOLF_APPS_TOKEN! });

const { uuid: project } = await hw.projects.create({ name: 'shop' });
const server = (await hw.servers.purchased()).find((s) => s.kind === 'app' && s.status === 'ready')!;

const app = await hw.applications.createFromGit({
    project_uuid: project,
    environment_name: 'production',
    server_uuid: server.server_uuid!,
    git_repository: 'https://github.com/acme/shop',
    git_branch: 'main',
    build_pack: 'nixpacks',
    ports_exposes: '3000',
});
await hw.applications.setEnvs(app.uuid, { NODE_ENV: 'production' });

const deployment = await hw.deployAndWait(app.uuid);
console.log(deployment.status);
```

Resources are addressed by their `uuid`; responses use the API's own field names and the types are exported (`Application`, `Deployment`, `ManagedDatabase`, ...).

## Links

- [SDK documentation and reference](https://app.hostwolf.net/developers/sdk)
- [REST API reference](https://app.hostwolf.net/developers/api)
- [MCP server](https://github.com/HostWolf/hostwolf-mcp) (`npx -y @hostwolf/mcp`) and [command-line tool](https://github.com/HostWolf/hostwolf-cli) (`npm i -g @hostwolf/cli`)
- [Release notes](https://app.hostwolf.net/developers/changelog)

MIT licence. Copyright (c) 2026 Kewlify LLC.
