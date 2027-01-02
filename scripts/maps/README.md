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
| Disk | about 600 MB, three times that during a refresh | about 1 GB, 2.5 GB during a refresh |
| Setting in `apps/web/.env` | `VALHALLA_URL="http://127.0.0.1:8002"` | `PHOTON_URL="http://127.0.0.1:2322"` |

Measured on 31 December 2026 in a container with these limits and one processor, not on the live server. A town route took
0.2 s the first time and about 10 ms after that; comparing 5 riders 50 ms; ordering 24 stops up to 2.2 s; a search 0.1 s.

## Do both fit in 8 GB?

The road engine: yes. The deploys of 31 December 2026 found 5.9 to 6.1 GB free. A site build takes 3/4 of what is free, 4 GB at
most (`scripts/deploy-remote.sh`), so it needs 5.5 GB free to stay as it is now, and the road engine leaves that.

Place search as well: yes, a little tighter. On 2 January 2027 about 6.0 GB was free with the road engine running. Place search
keeps 450 to 800 MB of that, which leaves 5.2 to 5.5 GB, so a build gets 3.9 to 4 GB. Look at `maps-status` after the first days,
and remove it again when a build runs out of memory. The makers of Photon only give numbers for the whole planet (95 GB of disk,
64 GB of memory): https://github.com/komoot/photon/blob/1.3.0/README.md

The scripts check memory and disk and stop, before changing anything, when there is too little.

## Install or refresh the roads

Nobody has to log in to the server. Everything is on GitHub, Actions, "Run workflow", branch main:

1. "Server ops", `maps-check`: free memory and disk, and whether there is room. Changes nothing.
2. "Maps data": builds the engine, its settings and the roads into one file and checks a real route. Needs about 3 GB of memory and
   10 to 15 minutes, which is why it does not happen on the live server. GitHub keeps the file for 14 days.
3. "Server ops", `maps-install-roads`: sends the newest file to the server, starts the engine and asks it for a route. Only when it
   answers, the site is told to use it, with one restart. If the site is not healthy after that, its old settings come back.
4. "Server ops", `maps-status`: does it run, does it answer, how much memory it holds.

A refresh is steps 2 and 3 again, every one to three months; the site is not restarted. If the new data gives no route, the old
data comes back. The engine is away for a second, or for some minutes when the new data is bad, and the site uses estimates.

By hand on the server: `sudo bash scripts/maps/roads-server.sh install FOLDER`, then the `VALHALLA_URL` line and a restart.

## Install or refresh place search

"Server ops", `maps-install-search`: downloads the program and the places of India to the server (620 MB), starts it and asks it
for a place. Only when it answers, the site is told to use it, with one restart; if the site is not healthy after that, its old
settings come back. Run it again every few months for fresh data: no restart, and the old data comes back when the new data fails.

By hand on the server: `sudo bash scripts/maps/search-server.sh install`, then the `PHOTON_URL` line and a restart.

## Remove

Both take the setting out first (one restart) and then delete the program. "Server ops", `maps-remove`: the road engine, the site
goes back to estimates. `maps-remove-search`: place search, the site goes back to the public servers and has no suggestions.

## Good to know

- `systemctl status flavrly-roads flavrly-search`, `journalctl -u flavrly-roads`. Requests are not logged: they hold people's locations.
- When memory runs out, Linux stops these two before the site or the database. systemd starts them again, 5 times in 10 minutes at most.
- Riding times are the engine's times 1.5 (`TOWN_TIME` in `apps/web/src/server/geo/engine.ts`), because it assumes an open road.
  There is no live traffic.
- **Never used for money.** Delivery fees and rider pay use `routeDistance` and `OSRM_URL`. Do not set `OSRM_URL` for the maps.
- The checksums next to the OpenStreetMap and GraphHopper files are MD5: they find a broken download, not a swapped one. The programs
  themselves are pinned with SHA-256.
- Data © OpenStreetMap contributors, ODbL. The maps show that line.
