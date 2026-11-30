# Deploy to the NAS

The time tracker runs on the owner's Synology NAS (DS1819+) at `https://timetracker.codeable.nl`, reachable over
Tailscale only (roadmap decisions 15–18). GitHub Actions builds the images for `linux/amd64` and publishes them to
GHCR from `main`; the NAS pulls them.

```
device ── Tailscale ──▶ NAS: DSM reverse proxy (HTTPS, access profile) ──▶ 127.0.0.1:8080 ──▶ web (nginx)
                                                                                    │ /api/
                                                                                    ▼
                                                                     backend (Spring Boot) ──▶ db (PostgreSQL)
```

Only `web` has a port on the NAS. `backend` and `db` are reachable inside the compose project only; the backend's
health check on port 8081 is never forwarded.

The router forwards 80 and 443 to the NAS for the business website, so DSM's reverse proxy is reachable from the
internet. The time tracker's rule only lets Tailscale addresses (`100.64.0.0/10`) through; that, not DNS, keeps it
private.

## One-time setup

1. **GHCR packages public.** After the first publish from `main`: GitHub → profile → Packages →
   `time-tracker-ai/web` → Package settings → Change visibility → Public; the same for `time-tracker-ai/backend`.
   The NAS then pulls without logging in.
2. **Tailscale in TUN mode, also after a reboot.** In userspace mode, traffic over Tailscale reaches DSM as
   `127.0.0.1` and the access profile below would block the owner too. DSM falls back to userspace mode on every
   reboot, so a boot task sets it again: Control Panel → Task Scheduler → Create → Triggered Task → User-defined script,
   user `root`, event Boot-up, script:
   ```sh
   /var/packages/Tailscale/target/bin/tailscale configure-host; synosystemctl restart pkgctl-Tailscale.service
   ```
   Run it once by hand (select it → Run), then check over SSH that the interface exists:
   ```sh
   ip addr show tailscale0
   ```
   Check it again after the first reboot.
3. **Port 8080 free.** Over SSH: `sudo netstat -tlnp | grep ':8080 '` shows nothing. If it is taken, change the host
   port in `deploy/compose.yaml` (`127.0.0.1:<port>:8080`) and in step 5.
4. **Container project.** Container Manager → Project → Create: name `timetracker`, path e.g.
   `/volume1/docker/timetracker`, source: upload `deploy/compose.yaml`. Before building, create the database password
   (see [Adding the backend](#adding-the-backend)). Build and start.
5. **Reverse proxy rule.** Control Panel → Login Portal → Advanced → Reverse Proxy → Create:
   - source: HTTPS, host name `timetracker.codeable.nl`, port 443;
   - destination: HTTP, `localhost`, port 8080;
   - Access Control Profile: a new profile `tailscale-only` that allows `100.64.0.0/10` and denies all.
6. **Test before DNS.** From a device with Tailscale on (`<nas-ip>` is the NAS's Tailscale address):
   ```sh
   curl -sk -o /dev/null -w '%{http_code}\n' --resolve timetracker.codeable.nl:443:<nas-ip> \
     https://timetracker.codeable.nl/healthz
   ```
   prints `200`. From outside, a laptop tethered to the phone's mobile data with Tailscale off, against the public IP:
   ```sh
   curl -sk -o /dev/null -w '%{http_code}\n' --resolve timetracker.codeable.nl:443:<public-ip> \
     https://timetracker.codeable.nl/healthz
   ```
   prints `403`. That 403 proves the access profile works.
7. **Tailscale access controls.** By default every device in the tailnet reaches every port on the NAS (DSM, SSH,
   SMB). A policy limits that per device. Tailscale admin console → Access controls → edit the policy file:
   ```jsonc
   {
     "hosts": {
       "nas": "<nas-ip>",
       "laptop": "<laptop-ip>",
     },
     "grants": [
       // Every device of the owner: the time tracker.
       { "src": ["autogroup:member"], "dst": ["nas"], "ip": ["tcp:443"] },
       // The laptop also manages the NAS: DSM and SSH.
       { "src": ["laptop"], "dst": ["nas"], "ip": ["tcp:5001", "tcp:22"] },
     ],
   }
   ```
   - Saving it replaces the default "allow everything": add every port that is used over Tailscale, or it stops
     working. Home Assistant (8123), Z-Wave JS UI (8091) and SMB (445) are only used at home for now, which doesn't go
     through Tailscale; add their ports once they are used remotely over Tailscale.
   - The admin console is reached over the internet, not over the tailnet, so a wrong policy can always be fixed.
   - After saving: test step 6 again (`200`), and check DSM and Home Assistant from the phone and the laptop.
   - Make sure the work laptop is in the owner's own tailnet, not the employer's. Keep key expiry on for the laptop
     and the phone; turn it off for the NAS (Machines → NAS → Disable key expiry), so it never drops out.
8. **Certificate and DNS** (decision 18). Yourhosting has no DNS API, so Let's Encrypt's DNS-01 check is answered from
   a free zone at dynv6 that `_acme-challenge.timetracker` points to (DNS alias mode). acme.sh runs on DSM itself,
   renews the certificate and puts it into DSM.
   1. **dynv6.** Create an account at `dynv6.com`, a zone such as `timetracker-acme.dynv6.net`, and an HTTP token at
      `dynv6.com/keys`, limited to that zone if dynv6 offers it. Keep the token to yourself.
   2. **Records at Yourhosting** for `codeable.nl`:
      - A `timetracker` → `<nas-ip>`. No AAAA record: Tailscale's IPv6 addresses (`fd7a:115c:a1e0::/48`) are not
        in the access profile.
      - CNAME `_acme-challenge.timetracker` → `_acme-challenge.timetracker-acme.dynv6.net`.

      Check once they are live: `dig +short timetracker.codeable.nl` prints `<nas-ip>`, and
      `dig +short CNAME _acme-challenge.timetracker.codeable.nl` prints the dynv6 name.
   3. **Install acme.sh** over SSH as root (`sudo -i`), from a release, into a folder that survives DSM updates:
      ```sh
      cd /tmp
      wget -O acme.sh.tar.gz https://github.com/acmesh-official/acme.sh/archive/refs/tags/3.1.7.tar.gz
      tar xzf acme.sh.tar.gz && cd acme.sh-3.1.7
      sh ./acme.sh --install --nocron --home /usr/local/share/acme.sh --accountemail <your-email>
      ```
      `sh` runs it because DSM doesn't allow running programs from `/tmp` (`./acme.sh` gives "Permission denied"); the
      installed copy in `/usr/local/share/acme.sh` runs directly. It doesn't upgrade itself: it stays at this version until `acme.sh --upgrade` is run by hand.
   4. **Issue the certificate.** `read -s` keeps the token out of the shell history; acme.sh stores it in its own
      root-only folder for renewals, so it is removed from the shell afterwards.
      ```sh
      read -rs DYNV6_TOKEN && export DYNV6_TOKEN
      /usr/local/share/acme.sh/acme.sh --home /usr/local/share/acme.sh --server letsencrypt --issue \
        --dns dns_dynv6 -d timetracker.codeable.nl --challenge-alias timetracker-acme.dynv6.net
      unset DYNV6_TOKEN
      ```
   5. **Put it into DSM.** A temporary admin account does the import, so no DSM password is stored:
      ```sh
      export SYNO_USE_TEMP_ADMIN=1 SYNO_CREATE=1 SYNO_CERTIFICATE=timetracker
      /usr/local/share/acme.sh/acme.sh --home /usr/local/share/acme.sh --deploy -d timetracker.codeable.nl \
        --deploy-hook synology_dsm
      ```
      Then Control Panel → Security → Certificate → Settings: for the service `timetracker.codeable.nl`, pick the
      certificate `timetracker`. Renewals find it by that description, so don't rename it. They also log in to DSM
      on `http://localhost:5000`; if DSM's HTTP port changes, renewals need `SYNO_PORT` set.
   6. **Renewal.** Control Panel → Task Scheduler → Create → Scheduled Task → User-defined script, user `root`, daily:
      ```sh
      /usr/local/share/acme.sh/acme.sh --cron --home /usr/local/share/acme.sh
      ```
      It renews when Let's Encrypt's renewal window opens, about two thirds into the certificate's life, and
      deploys to DSM again. In the task's settings, turn on "Send run details by email" with "only when the script
      terminates abnormally" (needs Control Panel → Notification → Email). That email is the only alarm, since
      Let's Encrypt sends no expiry warnings: a failing renewal, for example because dynv6 is gone, must be noticed
      within the remaining third.
   7. **HSTS.** Once the browser shows the app without a warning: edit the reverse proxy rule and turn on HSTS. From
      then on an expired certificate can't be clicked through in the browser, which makes the renewal email above
      matter even more.
   8. **Test.** From a device with Tailscale on, `https://timetracker.codeable.nl` opens without a warning, and
      `curl -s -o /dev/null -w '%{http_code}\n' https://timetracker.codeable.nl/healthz` prints `200` without `-k`.
      Test 6's check from outside still prints `403`.

## Adding the backend

Once, when the compose file first has `backend` and `db` (step 8 of the roadmap). Over SSH in the project folder
(`/volume1/docker/timetracker`):

1. **Password.** PostgreSQL's password lives in `.env` next to `compose.yaml`, readable by root only, never in git:
   ```sh
   sudo sh -c 'umask 077; printf "POSTGRES_PASSWORD=%s\n" "$(openssl rand -base64 24)" > .env'
   ```
   PostgreSQL only reads it when the database is created on the first start; changing `.env` later doesn't change
   the password of an existing database.
2. **Compose file.** Replace `compose.yaml` in the project folder with the new `deploy/compose.yaml` (File Station),
   then, over SSH rather than Container Manager's buttons:
   ```sh
   sudo docker compose pull && sudo docker compose up -d --wait --wait-timeout 180
   ```
   (`--wait`: see [Updating](#updating).)
3. **Check.** `sudo docker compose ps` shows `db` and `backend` as `healthy` and `web` as `Up`. From a device with
   Tailscale on:
   ```sh
   curl -s https://timetracker.codeable.nl/api/
   ```
   prints the backend's JSON (`"title":"Not Found"`), not nginx's 502 page; `https://timetracker.codeable.nl` still
   opens the app.
4. **Measure memory** (decision 22): right after the start and again after a few minutes,
   ```sh
   sudo docker stats --no-stream
   ```
   The first measurement on the NAS, with an empty database: backend 179 MB of its 320 MB, the database 84 MB of
   128 MB (since raised to 192 MB) and nginx 6 MB of 64 MB (decision 22). Measure again once sync carries real data;
   if a container then comes close to its limit, or stays far below it, the limits are adjusted in a follow-up PR.

The database lives in the Docker volume `timetracker_db-data`; a nightly `pg_dump` for Hyper Backup follows in a
later PR.

## Updating

After a merge to `main` the new images are in GHCR a few minutes later, once both `publish` jobs of the run on `main`
have finished (Actions tab); pulling before that gets the old images. On the NAS, over SSH in the project folder:

```sh
sudo docker compose pull && sudo docker compose up -d --wait --wait-timeout 180
```

Container Manager's Build doesn't always pull a newer `latest`, so SSH is the reliable way.

`--wait` returns once every container with a health check is `healthy`. That takes half a minute to a minute, as the
first health check runs 30 s after the start; until the backend is up, nginx answers `/api/` with a 502. If a container
doesn't become healthy within 3 minutes, the command fails and names it; `sudo docker compose ps` and
`sudo docker compose logs --tail 60 <service>` show why.

Check from a device with Tailscale on that the backend answers:

```sh
curl -s 'https://timetracker.codeable.nl/api/changes?limit=1'
```

prints a page of at most one change (`{"labels":[…],…,"sequence":…,"more":…}`; empty lists until a device syncs).

The first time a browser opens a version that syncs, it sends all the data it has to the backend and fetches what
the backend has, so data entered before the backend existed ends up on every device. That happens as soon as the app
opens, so remove data that should not be shared before opening it: in Chrome's DevTools, Application → Local
storage → the app's address, delete the `timetracker.*` keys.

Then open the app on the laptop and the phone: both show `✓ Synced` in the header (next to the menu icon on a
phone). A label added on one shows on the other after switching to it. `Can't reach the server` means the browser gets
no answer from `/api/`: check the backend as above.

## Building locally

From the repo root, for the NAS's platform:

```sh
docker buildx build --platform linux/amd64 --load -t timetracker-web web
docker run --rm -p 8080:8080 timetracker-web
docker buildx build --platform linux/amd64 --load -t timetracker-backend backend
```

The backend needs a database; `./mvnw spring-boot:test-run` in `backend/` runs it against a PostgreSQL container
instead. To try the whole stack, build both images natively (without `--platform`, which emulates amd64 and distorts
memory use) under the names in `deploy/compose.yaml`, and run
`docker compose -f deploy/compose.yaml --env-file <a .env outside the repo> -p tt-local up -d --pull never`.
