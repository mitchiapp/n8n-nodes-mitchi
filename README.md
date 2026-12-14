# Mitchi for n8n

Use the Mitchi node to look up connected social channels, save unpublished drafts, validate a reviewed revision, schedule posts, and check delivery status.

## Install

Once the package is available on npm, open **Settings → Community Nodes → Install** in self-hosted n8n and enter `n8n-nodes-mitchi`. See [n8n community node installation](https://docs.n8n.io/integrations/community-nodes/installation-and-management/).

To install from source, run `npm ci --ignore-scripts` and `npm pack`. Install the resulting archive in the n8n user's `~/.n8n/nodes` directory and restart n8n. Queue workers need the same package version as the main instance. See [n8n manual installation](https://docs.n8n.io/integrations/community-nodes/installation-and-management/manual-installation/).

## Connect

1. In the intended Mitchi workspace, open **Account → API & MCP → Create REST key**.
2. Enable **Read workspace**. For **Create Draft** and **Validate Draft**, also enable **Manage drafts**. For **Schedule**, enable **Publish posts**.
3. Add a **Mitchi API** credential in n8n and paste the key into **Workspace REST Key**.
4. Add a **Mitchi** node and select **Channel** or **Post**.

The credential sends the key as a bearer header to `https://publisher.mitchi.app/v1`. Store it in the n8n credential and share workflow exports without credentials. See the [Mitchi REST API reference](https://publisher.mitchi.app/v1/docs).

## Operations

| Resource | Operation | Behavior |
| --- | --- | --- |
| Channel | List | Lists connected destinations supported by the node. |
| Channel | Get | Reads a connected destination by ID. |
| Post | Create Draft | Saves an unpublished draft with a caption, destination IDs, and an optional Mitchi image ID. |
| Post | Validate Draft | Checks the reviewed post ID and revision and returns a short-lived validation token when valid. |
| Post | Schedule | Schedules the validated revision at a specified time. |
| Post | Get Status | Reads the post and its per-destination deliveries. |

Use a stable source reference such as `airtable:calendar:record123` for each write. Keep the reference and inputs the same when repeating the same write. A changed payload under the same reference returns a conflict. If a scheduling result is uncertain, use **Get Status** before starting another scheduling intent.

Continue from **Validate Draft** to **Schedule** only when `valid` is true. Map its `validationToken` into **Schedule** within five minutes and use the same reviewed post ID and revision. Set the scheduled instant with its UTC offset and matching IANA time zone, for example `2030-01-15T10:00:00+02:00` and `Africa/Cairo`.

## Built-in MCP Client example

The [example workflow](examples/mitchi-draft-via-mcp.json) uses n8n's built-in MCP Client and a separate Mitchi MCP workspace key. Set the key in a **Bearer Auth** credential and select it in each MCP Client step. In **Approved Source Row**, supply a connected channel ID and an approved caption, then set `approved` to `true` to save an unpublished draft. Scheduling additionally requires `scheduleApproved` set to `true` and an MCP key with **Publish posts**. The example starts inactive and contains no credentials. See the [n8n MCP Client](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.mcpclient/).

## Development

```sh
npm ci --ignore-scripts
npm run lint
npm test
npm pack
```

Tests use mocked responses. The [manual npm release workflow](.github/workflows/publish.yml) publishes from `main` through [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with provenance. The trusted publisher uses repository `mitchiapp/n8n-nodes-mitchi` and workflow filename `publish.yml`.

## License

[MIT](LICENSE)
