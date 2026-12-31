# Our own map services

Two optional programs on the live server, reachable from that server only. Neither needs a key or a payment. Without them the
site still works: routes and times are straight-line estimates and say so, and place search uses the public servers when
somebody presses Search.

| | Road engine (Valhalla 3.9.3) | Place search (Photon 1.3.0) |
|---|---|---|
| Gives | routes, turn steps, arrival times, stop order, the area a branch reaches | suggestions while typing, landmarks near a pin |
| Covers | Andhra Pradesh and Telangana | India |
| Memory it keeps | about 300 MB | 450 to 800 MB |
| Hard limit (with file cache) | 900 MB | 1300 MB |
| Disk | about 600 MB, twice that during a refresh | about 1 GB, 2.5 GB during a refresh |
| Setting in `apps/web/.env` | `VALHALLA_URL="http://127.0.0.1:8002"` | `PHOTON_URL="http://127.0.0.1:2322"` |

Measured on 31 December 2026 in a container with these limits and one processor, not on the live server. A town route took
0.2 s the first time and about 10 ms after that; comparing 5 riders 50 ms; ordering 24 stops up to 2.2 s; a search 0.1 s.

## Do both fit in 8 GB?

The road engine: yes. Both: only when the site is not built on the same machine. A site build wants 4 GB free
(`scripts/deploy-remote.sh`), next to Postgres and the running site. So:

1. Install the road engine. It is the one riders need.
2. Watch `free -m` for a few days, during a site update too.
3. Add place search only if at least 5 GB is available while no build runs. Otherwise use a 16 GB server, or build the site elsewhere.

The scripts check this and stop, before changing anything, when there is too little memory or disk.

## Install or refresh the roads

1. GitHub, Actions, "Maps data", Run workflow. It builds the data, checks a real route and offers a download named `roads`.
   Building needs about 3 GB of memory and 10 to 15 minutes, which is why it does not happen on the live server.
2. Unzip the download into a folder on the server (`roads.tar` and `roads.tar.sha256`).
3. `sudo bash scripts/maps/roads-server.sh install FOLDER`
4. First time only: add the `VALHALLA_URL` line and restart the site.

A refresh every one to three months is enough. If the new data gives no route, the script puts the old data back. The engine is
away for some seconds during a refresh, and the site uses estimates.

## Install or refresh place search

`sudo bash scripts/maps/search-server.sh install`, then the `PHOTON_URL` line the first time. Same way back when it fails.

## Remove

`sudo bash scripts/maps/roads-server.sh uninstall` or `search-server.sh uninstall`, and take the line out of `.env`.

## Good to know

- `systemctl status flavrly-roads flavrly-search`, `journalctl -u flavrly-roads`. Requests are not logged: they hold people's locations.
- When memory runs out, Linux stops these two before the site or the database, and systemd starts them again.
- Riding times are the engine's times 1.5 (`TOWN_TIME` in `apps/web/src/server/geo/engine.ts`), because it assumes an open road.
  There is no live traffic.
- **Never used for money.** Delivery fees and rider pay use `routeDistance` and `OSRM_URL`. Do not set `OSRM_URL` for the maps.
- The checksums next to the OpenStreetMap and GraphHopper files are MD5: they find a broken download, not a swapped one. The programs
  themselves are pinned with SHA-256.
- Data © OpenStreetMap contributors, ODbL. The maps show that line.
