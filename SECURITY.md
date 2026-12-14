# Security

## Report a vulnerability

Use GitHub's private vulnerability reporting for this repository or email `hello@mitchi.app`. Include the package and n8n versions, the affected operation, and steps to reproduce the issue with test data. Keep credentials and workspace data out of the report. [Report privately on GitHub](https://github.com/mitchiapp/n8n-nodes-mitchi/security/advisories/new)

## Dependency scope

The installed package uses the `n8n-workflow` library supplied by the n8n host. It installs no additional runtime packages. Use a supported n8n release to receive fixes for the host and its dependencies.

The December 14, 2026 production audit found zero issues. The full audit reported 19 high and 18 moderate findings in the upstream development toolchain. All high findings trace to an advisory affecting Zod 3, which is pinned by n8n's development dependencies. [Zod security advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)

The release workflow builds only from this repository's `main` branch and skips dependency lifecycle scripts during installation. The build job has read-only repository access. A separate job uses short-lived npm credentials to publish the built archive. Run `npm audit --omit=dev` to check the package's production dependencies and `npm audit` to check the development tree.
