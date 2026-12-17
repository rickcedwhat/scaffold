# Offline environment doctor

With dependencies installed in a Scaffold checkout containing the doctor, set the checkout path below and run from any other project:

```sh
checkout="/absolute/path/to/scaffold"
scaffold="$checkout/packages/cli/bin/scaffold.mjs"
node "$scaffold" env doctor
node "$scaffold" env doctor "$PWD" --json
```

The optional directory defaults to the caller's working directory. No project install, login or network is required. Exit 0 means a report was produced, including unavailable states. Invalid invocations exit nonzero. JSON mode emits one object on stdout. Nothing is persisted.

## Proposed v1 contract

[Reusable cases](doctor-fixtures.json) pair synthetic root files with exact expected reports. A null fixture file represents a directory at that path. For example, the mixed case returns:

```json
{
  "version": 1,
  "local": { "state": "compared", "total": 2, "present": 1, "missing": ["B"] },
  "provider": { "kind": "infisical", "path": "explicit", "verification": "unverified" },
  "runtime": "unknown"
}
```

- Require numeric version 1. Ignore extra fields and decline unknown versions.
- Only `compared` includes counts and sorted missing template names. Total counts distinct root .env.example assignments. Present counts matches in .env or .env.local, including empty assignments. Missing local files count as empty. Other shapes are `{"state":"no-template"}` and `{"state":"unavailable"}`. No comparison means no inferred zeroes.
- Provider kind is `infisical` for a recognizable project binding, `none` for no evidence, `unknown` for ambiguous evidence such as a script alone, or `unavailable` for failed reads or decoding. Verification is `not-applicable` for none and `unverified` otherwise. Runtime is always `unknown`, even with complete local coverage.
- Root .infisical.yaml takes precedence over .infisical.json. Recognized fields are secrets-management.project-id and secret-path (also default-secret-path), or workspaceId and defaultSecretPath in JSON. A generated dev command like `infisical run --path=/demo --silent -- vite` supplies the path. Complex Infisical dev commands leave it unknown. Path is only `explicit` or `unknown`. No folder, ID, raw command, value or local-only name is returned.
- Root files only, regular UTF-8 files up to 256 KiB each. Supports assignment syntax, optional export and multiline quoted values. Unsupported assignments may make comparison unavailable. No shell evaluation, parent search, mode files, environment expansion, credential checks or provider calls.

## Dashboard and plugin handoff

Run asynchronously on registration, explicit refresh or debounced changes to the six inputs. Cache the sanitized report by project with a timestamp outside the inspected directory. Serve status polls from cache. Display “absent locally” separately from provider evidence. Pass only allowlisted summary fields to cards. Keep credentials out of both UI layers.

A future opt-in check could verify a specific project, environment and folder using provider metadata. Report scope and freshness separately, preserve the local comparison, and version any changes to verification or runtime semantics. Remote key presence alone cannot establish what a running process received.
