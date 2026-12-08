import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: repositoryRoot, stdio: "inherit" });
console.log("Installed the repository sensitive-data pre-commit guard in this clone.");
