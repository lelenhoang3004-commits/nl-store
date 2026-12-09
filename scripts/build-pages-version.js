import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputFile = path.join(repositoryRoot, "frontend", "frontend-build.js");

export function createFrontendBuildInfo(environment = process.env, cwd = repositoryRoot) {
  const isCloudflarePages = environment.CF_PAGES === "1";
  const commitSha = environment.CF_PAGES_COMMIT_SHA
    || environment.WORKERS_CI_COMMIT_SHA
    || readGitValue(["rev-parse", "HEAD"], cwd);
  const branch = environment.CF_PAGES_BRANCH
    || environment.WORKERS_CI_BRANCH
    || readGitValue(["branch", "--show-current"], cwd);
  const deploymentUrl = environment.CF_PAGES_URL || null;

  if (isCloudflarePages && !environment.CF_PAGES_COMMIT_SHA) {
    throw new Error("Cloudflare Pages did not provide CF_PAGES_COMMIT_SHA; refusing to publish an unidentified frontend build.");
  }
  if (!/^[a-f0-9]{40}$/i.test(commitSha || "")) {
    throw new Error("Could not determine a full frontend Git commit SHA.");
  }
  if (!branch) throw new Error("Could not determine the frontend production branch.");

  return { commitSha: commitSha.toLowerCase(), branch, deploymentUrl };
}

export function renderFrontendBuildInfo(info) {
  return `globalThis.NL_STORE_BUILD_INFO = Object.freeze(${JSON.stringify(info)});\n`;
}

export function validatePagesProxyConfig(projectRoot = repositoryRoot) {
  const routesPath = path.join(projectRoot, "frontend", "_routes.json");
  const functionPath = path.join(projectRoot, "functions", "api", "v1", "[[path]].js");
  if (!existsSync(routesPath) || !existsSync(functionPath)) {
    throw new Error("Cloudflare Pages API proxy requires frontend/_routes.json and functions/api/v1/[[path]].js.");
  }

  let routes;
  try {
    routes = JSON.parse(readFileSync(routesPath, "utf8"));
  } catch {
    throw new Error("Cloudflare Pages route manifest is not valid JSON.");
  }

  const includes = Array.isArray(routes.include) ? routes.include : [];
  const excludes = Array.isArray(routes.exclude) ? routes.exclude : [];
  if (routes.version !== 1 || !includes.includes("/api/v1") || !includes.includes("/api/v1/*")
      || excludes.some((route) => route === "/api/v1" || route.startsWith("/api/v1/"))) {
    throw new Error("Cloudflare Pages route manifest must invoke the Function only for /api/v1 routes.");
  }
  return true;
}

function readGitValue(args, cwd) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validatePagesProxyConfig();
  const buildInfo = createFrontendBuildInfo();
  writeFileSync(outputFile, renderFrontendBuildInfo(buildInfo), "utf8");
  console.log(`Wrote frontend build identity for ${buildInfo.branch} at ${buildInfo.commitSha}.`);
}
