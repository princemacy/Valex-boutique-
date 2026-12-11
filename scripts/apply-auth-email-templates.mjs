#!/usr/bin/env node
/**
 * Apply VAlex's branded Supabase Auth email templates and, when supplied,
 * configure the production SMTP relay. Default mode is DRY RUN.
 * Never stores or prints the Management API token or SMTP credentials.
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
if (!patch.mailer_templates_confirmation_content?.includes("{{ .Token }}") ||
    patch.mailer_templates_confirmation_content.includes("{{ .ConfirmationURL }}")) {
  throw new Error("The signup confirmation template must contain {{ .Token }} and must not contain {{ .ConfirmationURL }}.");
}

const smtpFrom = process.env.VALEX_AUTH_SMTP_FROM || "";
const smtpUser = process.env.VALEX_AUTH_SMTP_USER || "";
const smtpPass = process.env.VALEX_AUTH_SMTP_PASS || "";
const smtpHost = process.env.VALEX_AUTH_SMTP_HOST || "smtp-relay.brevo.com";
const smtpPort = process.env.VALEX_AUTH_SMTP_PORT || "587";
const smtpValues = [smtpFrom, smtpUser, smtpPass];
const smtpConfigured = smtpValues.every(Boolean);
const smtpPartiallyConfigured = smtpValues.some(Boolean);

if (smtpPartiallyConfigured && !smtpConfigured) {
  throw new Error("SMTP configuration is incomplete. Provide VALEX_AUTH_SMTP_FROM, VALEX_AUTH_SMTP_USER and VALEX_AUTH_SMTP_PASS together.");
}
if (smtpConfigured) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(smtpFrom)) throw new Error("VALEX_AUTH_SMTP_FROM must be a verified sender email address.");
  if (!/^(587|465|2525)$/.test(smtpPort)) throw new Error("VALEX_AUTH_SMTP_PORT must be 587, 465 or 2525.");
  Object.assign(patch, {
    external_email_enabled: true,
    mailer_autoconfirm: false,
    smtp_admin_email: smtpFrom,
    smtp_host: smtpHost,
    smtp_port: smtpPort,
    smtp_user: smtpUser,
    smtp_pass: smtpPass,
    smtp_sender_name: "VAlex",
    rate_limit_email_sent: 30
  });
}

console.log("VAlex Supabase Auth template keys:", Object.keys(patch).length);
console.log("Project ref:", project);
console.log("Mode:", apply ? "APPLY" : "DRY RUN");
console.log("Custom SMTP:", smtpConfigured ? "configured from protected environment variables" : "not supplied");
if (!apply) {
  console.log("No network request was made. Review the planned configuration before applying.");
  process.exit(0);
}
if (!/^[a-z0-9]{20}$/.test(project)) throw new Error("Project ref format invalid.");
if (!token) throw new Error("Set SUPABASE_ACCESS_TOKEN to a fine-grained token with auth_config_write and project_admin_write.");
if (!smtpConfigured) throw new Error("Production Auth email delivery requires VALEX_AUTH_SMTP_FROM, VALEX_AUTH_SMTP_USER and VALEX_AUTH_SMTP_PASS. Supabase's built-in email service is not suitable for public users.");

const url="https://api.supabase.com/v1/projects/"+encodeURIComponent(project)+"/config/auth";
const response=await fetch(url,{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(patch)});
if(!response.ok){const body=await response.text();throw new Error("Supabase Management API rejected the update (HTTP "+response.status+"). "+body.slice(0,400));}
const verify=await fetch(url,{headers:{Authorization:"Bearer "+token}});
if(!verify.ok)throw new Error("Configuration updated, but read-back verification failed (HTTP "+verify.status+").");
const current=await verify.json();
const mismatches=Object.keys(patch).filter(key=>current[key]!==patch[key]);
if(mismatches.length)throw new Error("Read-back mismatch for: "+mismatches.join(", "));
console.log("Verified: OTP template, mandatory email confirmation, SMTP relay and rate limit match the hosted Auth configuration.");
