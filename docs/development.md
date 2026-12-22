# Development

```sh
# Install
pnpm install

# Run in development mode (uses ts-node, no build required)
./bin/dev.js <COMMAND>

# Lint
pnpm lint

# Run tests
pnpm test

# Build
pnpm build

# Run end-to-end tests (builds first)
pnpm test:e2e
```

## End-to-end tests

End-to-end tests live in `e2e/specs/<name>/*.e2e.ts` and are separate from `pnpm test`. They use [`@microsoft/tui-test`](https://github.com/microsoft/tui-test) to run the built CLI (`bin/run.js`) in a real pseudo-terminal and assert on what is visible on screen. Each test points `HOME` at a temporary directory containing a throwaway credentials file and sets `GRAPHQL_ENDPOINT` to a local mock API (see `e2e/support/fake-environment.ts`), so they never touch your real profiles or the Amplience API. `pnpm test:e2e` first rebuilds `dist/` and regenerates `oclif.manifest.json`, so the specs always run the current build. The manifest is git-ignored and left behind afterwards; use `pnpm wf` (`bin/dev.js`, which runs from `src/`) to try commands by hand.

### Layout

| Folder | Contents |
| --- | --- |
| `e2e/specs/<name>/` | Related specs and their local mock handlers and fixtures (for example `e2e/specs/whoami/`, `e2e/specs/set-flow-status/`). The import folder has one spec per entity and a shared import harness. |
| `e2e/mocks/` | Mocks shared by several specs (`auth.ts`, `unauthorized.json`) and the `api.ts` helpers (`mockQuery`, `mockMutation`, `mockOperationContaining`) that answer a request with a JSON file. |
| `e2e/support/` | Shared infrastructure: the mock GraphQL server (including the log of requests the CLI sent), profile store and `startFakeEnvironment()`. No domain knowledge. |

Each source file starts with a comment saying which layer it belongs to and what it does.

### Mocking GraphQL

The mock API has no built-in data: it answers only what a spec registers, and replies to anything else with the GraphQL error `No mock registered for <type> <name>`. Mocks are [MSW](https://mswjs.io) GraphQL handlers, so any query or mutation can be mocked, with any data, errors or HTTP status.

Each response lives in a JSON file named for what it models, next to the spec that uses it (for example `e2e/specs/set-flow-status/mocks/get-flow-a-disabled.json`). It is the complete GraphQL body (`data` and/or `errors`), so it can be read on its own. The spec's `<name>.mocks.ts` imports the JSON and turns it into a handler with the helpers in `e2e/mocks/api.ts`:

```ts
// e2e/specs/set-flow-status/set-flow-status.mocks.ts
import {mockQuery} from '../mocks/api.js'
import flowADisabled from './mocks/get-flow-a-disabled.json' with {type: 'json'}

export const getFlowA = () => mockQuery('GetContentFlow', flowADisabled)
```

```ts
environment.use(getFlowA('DISABLED'), setFlowStatus())
// ...run the CLI and assert...

// The latest registered mock wins, so mock the same request again to change the response.
environment.use(getFlowA('ENABLED'))

environment.requests({type: 'mutation'}) // what the CLI actually sent
await environment.addProfile('hub-b', {hubId: 'hub-2', token: 'token-b'})
await environment.reset() // clears mocks and the request log, restores the baseline profile (`e2e` on `hub-1`)
```

Anonymous mutations cannot be matched by name; use `mockOperationContaining()` on the query text. Mocks used by only one spec stay in its folder; move one to `e2e/mocks/` only when a second spec needs it. Take operation names and response shapes from the service code under `src/commands/`. Call `environment.reset()` in `beforeEach` so specs stay independent.

### Import tests

The import specs keep synthetic export inputs separately from GraphQL responses and write them into a temporary directory per test. For a dependency reference, use a base64 GraphQL global ID with the appropriate entity kind and return a distinct target ID from the mock; assert that the later mutation uses the target ID.

They cover every import command, including deprecated ones. Commands with dependency support are exercised both with `--with-dependencies` and in read-only resolution mode; commands without that flag and whole-hub imports have their own scenarios.

Static list responses describe which target entities already exist. Assert mutation names, variables, ordering, counts and exit status rather than relying on a successful mock response. When a later CLI invocation must read a previous mutation, a spec-local stateful handler can model that behavior; recreate it for each test and still assert the original requests. These mocks verify CLI behavior, not persistence or schema validation by the real API.

Import backups are enabled by default. Use `--no-backup` when testing unrelated behavior, and use an isolated `--backup-dir` when testing snapshots, the manifest and the journal.

## Packaging

To try a production build the way it will be installed by end users, pack it into a tarball and install that globally instead of publishing:

```sh
pnpm install
pnpm build
pnpm pack
npm install -g ./amplience-workforce-cli-*.tgz
```

## Commit Convention

This project follows [Conventional Commits](https://www.conventionalcommits.org/). Commit messages are linted with [commitlint](https://commitlint.js.org/). The commit type decides the next version when releasing, and pull requests are squash-merged so the pull request title must follow the convention too. See [releasing.md](development/releasing.md).

## Releasing

Releases are published to npm with semantic-release through a manually started, approval-gated workflow. See [releasing.md](development/releasing.md) for how to cut a release, preview the next version and roll back.

## Import/export architecture

See [import-export-architecture.md](development/import-export-architecture.md) for a deep dive into the base command classes, importer contracts, and dependency orchestration behind the `--with-dependencies` import/export commands.

## Trigger webhooks architecture

See [trigger-webhooks-architecture.md](development/trigger-webhooks-architecture.md) for how `flows trigger webhooks` sends payloads, tracks the runs they start, persists state so it can be resumed, and keeps within rate limits. The user-facing behaviour is documented in [trigger-flows-in-bulk.md](user-guides/trigger-flows-in-bulk.md).

## Writing user guides

[User guides and recipes](user-guides/README.md) explain tasks, not implementation details. When changing user-visible behavior, update affected guides alongside the code. Keep shared explanations in [paradigms](paradigms/) and link to them; command references in [commands](commands/) are generated with `pnpm build && pnpm docs:build`, not hand-edited. `docs:build` reads the compiled `dist/` output, so always build first; otherwise the references describe whatever was last built, which may be another branch.

Keep each guide small and self-contained:

- State the goal, prerequisites, shell, and expected result.
- Explain placeholders and required files before the commands that use them.
- Use numbered steps, copyable commands, consistent filenames, and fictitious data.
- Use the default profile in guide examples. For transfers, switch it with `workforce profiles use` and verify the hub with `workforce whoami` before exporting or importing. Show supported dry runs before writes and explain warnings, overwrite behavior, and recovery limits.
- Include a way to verify the result and links to the relevant concepts and command reference.
- Make videos optional: no required step should exist only in a recording.

Keep local tarball installation instructions available. Check examples against command definitions and existing tests, and check that rendered Markdown and links work in your pull request. Do not execute live writes solely to check documentation without explicit authorization.
