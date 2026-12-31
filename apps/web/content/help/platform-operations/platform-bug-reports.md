---
title: Platform team: read bug reports and share them with Claude (super admin)
summary: For Flavrly super admins. Where reports from Report a bug arrive, how to group and close them, and how to give them to Claude safely.
audience: ALL
appArea: platform.bugs
tags: super admin, platform, bug reports, claude, screenshot, access key, errors
related: report-a-bug
language: en
---
This page is for the Flavrly platform team. Reports sent with **Report a bug** arrive at **Platform → Access & system → Bug reports**. Only a **Super Admin** can open them. Super admins get an email or a push message when a report arrives, at most one every 30 minutes.

## Work through the reports

1. Choose a status, area or role at the top. New reports show first.
2. **3 alike** means three reports have the same first error. Tap it to see only those.
3. Open a report to see the picture, browser errors, failed requests and matching server errors.
4. Set the **Status**, write a note, and tap **Save**.

Each time a report is opened, exported or changed, it is written to the **Audit log**.

## Give a report to Claude

- **Copy for Claude** copies one report as text. Paste it into Claude.
- **Download** saves a zip with the text, the data and the picture. **Download zip** above the list does this for up to 50 reports.
- To let Claude Code read reports by itself, create an access key (below) and run `node scripts/bug-reports.mjs`.

Reports can show names, addresses and orders. Never put them in GitHub: the code there is public.

## Create an access key

1. Sign in with your Google Authenticator code.
2. On **Bug reports**, under **Access keys for Claude**, give the key a name, choose how long it works, and tap **Create key**.
3. Copy the key. It is shown once.
4. Save it on your computer in the file `~/.flavrly/bug-reports-key`.

The key can only read bug reports. Tap **Switch off** to stop it at once.
