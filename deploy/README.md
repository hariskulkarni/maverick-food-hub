# Deploy artifacts

Drop-in files used by the production runbook in `../docs/PRODUCTION-DEPLOY.md`.

| File | Where it goes | Purpose |
|---|---|---|
| `nginx.conf` | `/etc/nginx/sites-available/restaurant-manager` (symlinked into `sites-enabled`) | Reverse proxy + SSE no-buffering + uploads serving + Cloudflare real-IP |
| `updating.html` | Stays at `/opt/restaurant-manager/deploy/` | The page nginx shows while the app restarts. No release installs `nginx.conf`. "Server ops" → `web-server-preview`, then `web-server-apply`, puts this page and HTTP/2 into the live files. Copy any other change by hand (certbot has edited the live file, so do not overwrite it), then `sudo nginx -t && sudo systemctl reload nginx` |
| `ecosystem.config.cjs` | Stays at `/opt/restaurant-manager/deploy/` | PM2 process definitions: `rm-web` (Next.js) + `rm-worker` (cron + escalations) |
| `backup.sh` | Stays at `/opt/restaurant-manager/deploy/` | Nightly backup of database and files, with an encrypted copy off the server (below) |
| `deploy.sh` | Stays at `/opt/restaurant-manager/deploy/` | `git pull` + `npm ci` + `prisma migrate deploy` + `npm run build` + `pm2 reload`, with rollback |
| `.env.production.example` | Copy → `/opt/restaurant-manager/apps/web/.env` | Every env var commented |

## Cheat sheet

```bash
# Initial bootstrap (VPS, as deploy)
cp deploy/.env.production.example apps/web/.env
nano apps/web/.env
cd apps/web && npm ci && npx prisma migrate deploy && npm run build
pm2 start /opt/restaurant-manager/deploy/ecosystem.config.cjs --env production
pm2 save

# Ship a new release (VPS, as deploy)
cd /opt/restaurant-manager && ./deploy/deploy.sh

# Roll back (VPS, as deploy)
./deploy/deploy.sh rollback
```

The master guide with the order-of-operations, gotchas, and pre-demo checklist
is in [`../docs/PRODUCTION-DEPLOY.md`](../docs/PRODUCTION-DEPLOY.md).

## Backups in Google Drive

Every night `backup.sh` puts an encrypted copy of the database and files in the owner's Google Drive, folder
`Flavrly-backup`: the last 7 days and the last 4 Sundays. It compares size and hash, checks the free space and
removes older copies for good. If any of this fails, the "last backup" alert and health page show it.

**Set up once, by the owner.** In the Google Cloud project that Flavrly sign-in already uses:

1. [Switch on the Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com): **Enable**.
2. [Audience](https://console.cloud.google.com/auth/audience) must say **In production**. In "Testing" the access ends after 7 days.
3. [Create a client](https://console.cloud.google.com/auth/clients/create): type **Desktop app**, name `Flavrly backup`, **Create**, **Download JSON** (leave it in Downloads).
4. On the Mac, in the repository folder: `bash scripts/backup-drive-mac.sh`. Choose the Google account, press **Allow**.
   Then keep a second copy of the key file it names. Without that key nobody can open the backups.
5. GitHub → Actions → **Configure backup** → Run workflow. It makes a backup at once and checks that it arrived.

The access covers only files this client made (`drive.file`), not the rest of the Drive. Do not delete the client.
It ends when the owner removes the access or when it is unused for six months; then repeat steps 4 and 5
(download a new JSON if the old one is gone).

**Restore.** `bash scripts/backup-drive-mac.sh fetch` downloads the newest copy to the Mac, opens it and tests it.
Without that Mac: download the two newest files from drive.google.com and run
`age -d -i backup-key.txt -o rm.dump.gz rm-<date>.dump.gz.age`. To test the dump in a throwaway database:
`BACKUP_FILE=<the .dump.gz> deploy/restore-drill.sh flavrly_drill` (with `DB_*` for that server). The drill on
the live server reads the local copy, because the private key is never there.
