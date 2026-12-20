import "dotenv/config";
import { spawn } from "node:child_process";
import { seed } from "../prisma/seed";
import { db } from "../lib/db";
async function main(){
  await seed(db);await db.$disconnect();
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","0.0.0.0",...process.argv.slice(2)],{stdio:"inherit",env:process.env});
  process.on("SIGINT",()=>server.kill("SIGINT"));process.on("SIGTERM",()=>server.kill("SIGTERM"));server.on("exit",code=>{process.exitCode=code??1;});
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
