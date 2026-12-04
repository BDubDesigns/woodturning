// Builds lathe.html once before the specs run (playwright.config.mjs globalSetup).
import { execFileSync } from "node:child_process";

export default function build() {
  execFileSync(process.execPath, ["tools/build.mjs"], { stdio: "inherit" });
}
