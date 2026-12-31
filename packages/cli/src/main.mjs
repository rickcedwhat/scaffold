import path from 'node:path';
import { USAGE, parseCliArgs } from './args.mjs';
import { loadConfig } from './config.mjs';
import { REPO_ROOT, ensureExamplesWorkspace, findFreePort, generateApp } from './generate.mjs';
import { getInfisicalToken, linkInfisical, useInfisicalDevScript } from './infisical.mjs';
import { RECIPES } from './recipes/index.mjs';
import { registerWithDashboard } from './register.mjs';
import { addSecretRecipe } from './secrets.mjs';

/**
 * @param {string[]} argv
 * @param {{
 *   repoRoot?: string;
 *   log?: (message: string) => void;
 *   register?: typeof registerWithDashboard;
 *   getToken?: typeof getInfisicalToken;
 *   linkSecrets?: typeof linkInfisical;
 *   exec?: import('./recipes/index.mjs').Exec;
 * }} [deps]
 * @returns {Promise<number>} process exit code
 */
export async function main(argv, deps = {}) {
  const repoRoot = deps.repoRoot ?? REPO_ROOT;
  const log = deps.log ?? console.log;
  const register = deps.register ?? registerWithDashboard;
  const getToken = deps.getToken ?? getInfisicalToken;
  const linkSecrets = deps.linkSecrets ?? linkInfisical;

  const args = parseCliArgs(argv);
  if (args.command === 'adopt') {
    const { previewAdoption, describeAdoption } = await import('./adopt.mjs');
    const report = previewAdoption(path.resolve(args.directory));
    log(args.json ? JSON.stringify(report) : describeAdoption(report));
    return 0;
  }
  if (args.command === 'doctor') {
    const { doctor, describeReport } = await import('./doctor.mjs');
    const report = doctor(path.resolve(args.directory));
    log(args.json ? JSON.stringify(report) : describeReport(report));
    return 0;
  }
  if (args.command === 'help') {
    log(USAGE);
    return 0;
  }
  if (args.command === 'secrets-add') {
    const result = await addSecretRecipe({
      recipe: RECIPES[args.recipe],
      app: args.app,
      environment: args.environment,
      config: loadConfig(repoRoot),
      exec: deps.exec,
    });
    log(
      `Created ${result.description} and stored ${result.envVars.join(', ')} in ` +
        `${result.secretPath} (${result.environment}). It overrides the shared value.`,
    );
    return 0;
  }

  const targetDir = path.join(repoRoot, 'examples', args.name);
  const port = args.port ?? await findFreePort(repoRoot);

  const { manager } = generateApp({
    repoRoot,
    targetDir,
    name: args.name,
    title: args.title,
    port,
    features: args.features,
    fallow: args.fallow,
  });
  const addedWorkspace = ensureExamplesWorkspace(repoRoot);

  log(`Created examples/${args.name} (port ${port})`);
  if (args.features.length > 0) log(`Features: ${args.features.join(', ')}`);
  if (addedWorkspace) log('Added "examples/*" to root workspaces.');

  if (args.infisical) {
    const token = await getToken();
    const result = token
      ? await linkSecrets({ name: args.name, targetDir, token })
      : { ok: false, reason: 'Infisical CLI not installed or not logged in (run `infisical login`)' };
    if (result.ok) {
      useInfisicalDevScript(targetDir, result.secretPath);
      log(`Linked Infisical folder ${result.secretPath} (imports shared secrets).`);
    } else {
      log(`Skipped Infisical setup: ${result.reason}. \`npm run dev\` uses plain Vite.`);
    }
  }

  if (args.register) {
    const result = await register({ name: args.title, directory: targetDir, port });
    log(
      result.ok
        ? `Registered "${args.title}" with the local dev dashboard.`
        : `Skipped dashboard registration: ${result.reason}`,
    );
  }

  const run = manager.name === 'npm' ? `npm --workspace=${args.name} run` : `${manager.name} run`;
  log(
    [
      '',
      'Next steps:',
      `  ${manager.name} install`,
      ...(args.fallow ? ['  # Commit the updated workspace lockfile and generated workflow.'] : []),
      ...(manager.name === 'npm' ? [] : [`  cd examples/${args.name}`]),
      `  ${run} dev`,
      `  ${run} test`,
    ].join('\n'),
  );
  return 0;
}
