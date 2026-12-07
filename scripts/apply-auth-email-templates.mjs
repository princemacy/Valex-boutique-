#!/usr/bin/env node
/**
 * Apply VAlex's branded Supabase Auth email templates.
 * Default mode is DRY RUN. Use --apply only after reviewing the planned keys.
 * Never stores or prints the Management API token.
 */
import { readFile } from "node:fs/promises";
const project = process.env.VALEX_SUPABASE_PROJECT_REF || "amigpgmtbyfobbcjlave";
const token = process.env.SUPABASE_ACCESS_TOKEN || "";
const apply = process.argv.includes("--apply");
const path = new URL("../supabase/email-templates/valex-auth-templates.json", import.meta.url);
const patch = JSON.parse(await readFile(path, "utf8"));
for (const [key, value] of Object.entries(patch)) {
  if (typeof value === "string" && value.length > 5000) throw new Error(key+" exceeds Supabase's 5000-character template limit.");
}
console.log("VAlex Supabase Auth template keys:", Object.keys(patch).length);
console.log("Project ref:", project);
console.log("Mode:", apply ? "APPLY" : "DRY RUN");
if (!apply) {
  console.log("No network request was made. Review the JSON, then run with --apply.");
  process.exit(0);
}
if (!/^[a-z0-9]{20}$/.test(project)) throw new Error("Project ref format invalid.");
if (!token) throw new Error("Set SUPABASE_ACCESS_TOKEN to a fine-grained token with auth_config_write and project_admin_write.");
const url="https://api.supabase.com/v1/projects/"+encodeURIComponent(project)+"/config/auth";
const response=await fetch(url,{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(patch)});
if(!response.ok){const body=await response.text();throw new Error("Supabase Management API rejected the update (HTTP "+response.status+"). "+body.slice(0,400));}
const verify=await fetch(url,{headers:{Authorization:"Bearer "+token}});
if(!verify.ok)throw new Error("Templates updated, but read-back verification failed (HTTP "+verify.status+").");
const current=await verify.json();
const mismatches=Object.keys(patch).filter(key=>current[key]!==patch[key]);
if(mismatches.length)throw new Error("Read-back mismatch for: "+mismatches.join(", "));
console.log("Verified: every requested Auth template and notification toggle matches the hosted Auth configuration.");
