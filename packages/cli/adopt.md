# Preview an existing project's environment

Run from the project you want to inspect, with dependencies installed in the Scaffold checkout.

```sh
scaffold="/absolute/path/to/scaffold/packages/cli/bin/scaffold.mjs"
node "$scaffold" env adopt
node "$scaffold" env adopt "$PWD" --json
```

From Scaffold itself, use `npm run scaffold -- env adopt /path/to/project`.

This command only previews. It requires no account, runs no project scripts, contacts no providers and writes no files. There is no apply flag. Use [env doctor](doctor.md) for the dashboard's separate coverage contract.

For example, if both files define one common key and each defines one additional key, a project without a template or provider returns:

```json
{
  "version": 1,
  "preview": true,
  "local": {
    "state": "scanned",
    "files": { ".env": 2, ".env.local": 2 },
    "distinct": 3,
    "overlaps": 1,
    "otherFiles": 0,
    "template": null
  },
  "provider": { "kind": "none", "path": "unknown", "verification": "not-applicable" },
  "runtime": "unknown",
  "next": "review-files"
}
```

## Reading the preview

- Only root .env and .env.local contribute keys. Absent files are omitted. Empty assignments count and repeated names within one file count once. Overlaps count names in both files regardless of values. Review precedence locally before moving anything.
- Other .env.* entries except .env.example are counted without opening them. Review these separately, especially mode-specific files.
- When .env.example exists, template contains total distinct template names, matched names and undocumented local names as counts. No names or values are printed. Counts include public settings and placeholders, so they cannot tell you how many secrets to import.
- The doctor's regular-file, UTF-8 and 256 KiB limits apply. On failed inspection local can be just `{"state":"unavailable"}`. Exit 0 means a report was produced. Invalid arguments exit nonzero.
- Provider evidence follows the doctor's rules. A binding gives no evidence of login, remote contents or runtime coverage.

The next field recommends one first step, in priority order. Always check the other counts too.

| next | What to do |
| --- | --- |
| unavailable | Check file access and input syntax. |
| review-provider | Resolve ambiguous provider evidence. |
| linked | Confirm the existing Infisical destination before considering an import. |
| review-files | Inspect overlapping keys or excluded entries locally. |
| review-keys | Decide which settings should be centrally managed. |
| empty | No supported local assignments were found. |
