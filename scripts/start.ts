import "dotenv/config";
import { spawn } from "node:child_process";
import { seed } from "../prisma/seed";
import { db } from "../lib/db";
async function main() {
  Object.assign(process.env,{NODE_ENV:"production"});
  await seed(db); await db.$disconnect();
  const child = spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname",process.env.APP_HOST || "0.0.0.0"],{stdio:"inherit",env:process.env});
  process.on("SIGINT",() => child.kill("SIGINT")); process.on("SIGTERM",() => child.kill("SIGTERM"));
  child.on("exit",code => { process.exitCode=code ?? 1; });
}
main().catch(e => {console.error(e.message);process.exitCode=1;});
