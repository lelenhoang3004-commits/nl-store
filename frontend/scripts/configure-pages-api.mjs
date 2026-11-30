import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PRODUCTION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const API_CONFIG_PATH = path.resolve(SCRIPT_DIRECTORY, "../assets/js/app-config.js");

export function resolvePagesApiConfig({ apiBaseUrl, branch, productionBranch = "main" }) {
  const normalizedBranch = String(branch || "").trim();
  const normalizedProductionBranch = String(productionBranch || "").trim();
  if (!normalizedBranch || !normalizedProductionBranch) {
    throw new Error("Cloudflare Pages branch and production branch must be explicitly known.");
  }

  let apiUrl;
  try {
    apiUrl = new URL(String(apiBaseUrl || ""));
  } catch {
    throw new Error("PUBLIC_API_BASE_URL must be a valid HTTPS API URL.");
  }
  if (apiUrl.protocol !== "https:" || apiUrl.username || apiUrl.password || apiUrl.search || apiUrl.hash) {
    throw new Error("PUBLIC_API_BASE_URL must be HTTPS and cannot contain credentials, query, or fragment data.");
  }

  const apiBase = `${apiUrl.origin}${apiUrl.pathname.replace(/\/+$/, "")}`;
  if (apiUrl.pathname.replace(/\/+$/, "") !== "/api/v1") {
    throw new Error("PUBLIC_API_BASE_URL must target the /api/v1 endpoint.");
  }

  if (normalizedBranch === normalizedProductionBranch && apiBase !== PRODUCTION_API_BASE_URL) {
    throw new Error("The production Pages branch must use the approved production API endpoint.");
  }
  if (normalizedBranch !== normalizedProductionBranch && apiBase === PRODUCTION_API_BASE_URL) {
    throw new Error("A Pages preview branch cannot target the production API.");
  }

  return Object.freeze({
    apiBaseUrl: apiBase,
    apiOrigin: apiUrl.origin
  });
}

export function replacePagesApiConfig(source, { apiBaseUrl, apiOrigin }) {
  const configBlock = /^window\.FASHION_API_BASE_URL\s*=\s*[^;]+;\s*\r?\nwindow\.FASHION_API_ORIGIN\s*=\s*[^;]+;\s*\r?\n/m;
  const matches = source.match(configBlock);
  if (!matches || matches.length !== 1) {
    throw new Error("Could not find exactly one frontend API config block to replace.");
  }

  return source.replace(configBlock,
    `window.FASHION_API_BASE_URL = ${JSON.stringify(apiBaseUrl)};\nwindow.FASHION_API_ORIGIN = ${JSON.stringify(apiOrigin)};\n`);
}

async function configureCloudflarePagesBuild(environment = process.env) {
  if (environment.CF_PAGES !== "1") {
    throw new Error("This script is only for a Cloudflare Pages build; CF_PAGES=1 was not present.");
  }

  const apiConfig = resolvePagesApiConfig({
    apiBaseUrl: environment.PUBLIC_API_BASE_URL,
    branch: environment.CF_PAGES_BRANCH,
    productionBranch: environment.CF_PAGES_PRODUCTION_BRANCH || "main"
  });
  const source = await fs.readFile(API_CONFIG_PATH, "utf8");
  const output = replacePagesApiConfig(source, apiConfig);
  await fs.writeFile(API_CONFIG_PATH, output, "utf8");
  console.log(`Configured Cloudflare Pages API target for branch '${environment.CF_PAGES_BRANCH}'.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await configureCloudflarePagesBuild();
}
