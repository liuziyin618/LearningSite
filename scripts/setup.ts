import "dotenv/config";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const cli = "node_modules/prisma/build/index.js";
const schema = "prisma/schema.prisma";

async function setup() {
  if (existsSync("prisma/migrations")) {
    execFileSync(process.execPath, [cli, "migrate", "deploy"], { stdio: "inherit" });
    return;
  }

  // The source release initializes empty databases only.
  const db = new PrismaClient();
  try {
    const [state] = await db.$queryRaw<{ initialized: boolean }[]>`SELECT to_regclass('"User"') IS NOT NULL AS initialized`;
    if (state.initialized) return;
    const tables = execFileSync(process.execPath, [
      cli, "migrate", "diff", "--from-empty", "--to-schema-datamodel", schema, "--script"
    ], { encoding: "utf8" });
    const constraints = readFileSync("prisma/constraints.sql", "utf8");
    execFileSync(process.execPath, [cli, "db", "execute", "--schema", schema, "--stdin"], {
      input: ["BEGIN;", tables, constraints, "COMMIT;"].join("\n"), stdio: ["pipe", "inherit", "inherit"]
    });
  } finally {
    await db.$disconnect();
  }
}

setup().catch(error => { console.error(error.message); process.exitCode = 1; });
