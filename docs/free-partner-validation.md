# VAlex partner feature: free validation path

The Supabase hosted Branching preview was rejected because it would incur hourly compute charges. Do not create it for this feature.

The repository is public. Standard GitHub-hosted Actions runners on public repositories are free according to GitHub's billing documentation. The workflow `.github/workflows/partner-sql-syntax.yml` uses a Python PostgreSQL parser to validate the migration's outer SQL syntax without connecting to production or creating a hosted database.

This is a syntax gate only. It does not replace the owner-run functional checks against the website, seller/partner accounts, wallet ledger, refunds, and permission enforcement. The partner feature was merged to `main`; its migration was applied to the VAlex production database and the mailer Edge Function was deployed. The Worker is published through the repository's Cloudflare Workers Builds integration. This CI workflow remains a disposable-database regression gate; it does not substitute for the owner-run functional checks.

Reference: https://docs.github.com/en/actions/concepts/billing-and-usage
