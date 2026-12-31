# Fallow for new and existing apps

`scaffold new recipe-box` includes Fallow 4.2.0 as an exact dev dependency.
Use `scaffold new recipe-box --no-fallow` to skip it entirely. Generation
doesn't run an installer. Run the suggested install at the repository root
and commit the updated lockfile along with the app and workflow.

The generator follows the root packageManager field, then a single lockfile
family, defaulting to npm. It assumes the workspace already supports the
chosen manager and includes examples/* (including pnpm-workspace.yaml for
pnpm). It doesn't convert workspace layouts. Use Node 22 or later.

## Review a change

From the app directory with a fetched base ref, run these scripts with your
workspace manager (replace npm with pnpm, yarn or bun as appropriate):

```sh
export FALLOW_AUDIT_BASE=origin/main
npm run fallow:audit
npm run fallow:brief
npm run fallow:decisions
```

The audit fails on new errors. Warnings such as duplication are visible
without failing the job. The brief summarizes review priorities and decisions
lists structural changes. No script applies fixes.

The repository-level workflow in .github/workflows/fallow-recipe-box.yml
runs on PRs touching the app or its workflow. It fetches full history,
installs from the workspace lockfile, and audits from the app directory
against the PR base SHA. This scope excludes sibling packages. Hoisted
installs can produce a missing local node_modules diagnostic, which can
limit dependency resolution. Use a root-level analysis for cross-app review.

Fallow discovers Vite, Vitest and TanStack entry points automatically.
The config excludes generated route artifacts and permits the starter's
validated env export before it has consumers. Remove the exception when
the app uses that export.

## Opt an existing project in manually

1. Create a branch. In the app directory, choose **one** installation command:

   | Manager | Command |
   | --- | --- |
   | npm | `npm install -D -E fallow@4.2.0` |
   | pnpm | `pnpm add -D -E fallow@4.2.0` |
   | Yarn | `yarn add -D -E fallow@4.2.0` |
   | Bun | `bun add -d --exact fallow@4.2.0` |

2. Merge these entries into package.json scripts, preserving existing commands:

   ```json
   {
     "fallow:audit": "fallow audit",
     "fallow:brief": "fallow audit --brief",
     "fallow:decisions": "fallow audit --decisions"
   }
   ```

3. Ignore `.fallow/` in Git. Start .fallowrc.json with
   `{"audit":{"gate":"new-only"}}` or merge that setting into existing config.
   For TanStack Router add `"ignorePatterns":["src/routeTree.gen.ts",".tanstack/**"]`.
   For other frameworks check detected entry points first. Add only runtime
   roots Fallow misses. Keep application routes and tests in scope.
4. Run the brief locally. In your existing pull_request job use
   `fetch-depth: 0` on checkout and the project's frozen install. After
   installation add this step, adapting the manager and working directory
   (omit working-directory for a standalone project):

   ```yaml
   - name: Audit changed code
     working-directory: examples/recipe-box
     env:
       FALLOW_AUDIT_BASE: ${{ github.event.pull_request.base.sha }}
     run: npm run fallow:audit
   ```

5. Verify a clean change passes and a temporary unused export in a reachable
   module fails. Remove the probe before merging. Existing projects receive
   no automatic edits.
