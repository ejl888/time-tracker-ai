# Deploy to the NAS

The web app runs on the owner's Synology NAS (DS1819+) at `https://timetracker.codeable.nl`, reachable over Tailscale
only (roadmap decisions 15–18). GitHub Actions builds the image for `linux/amd64` and publishes it to GHCR from `main`;
the NAS pulls it.

```
device ── Tailscale ──▶ NAS: DSM reverse proxy (HTTPS, access profile) ──▶ 127.0.0.1:8080 ──▶ web container (nginx)
```

The router forwards 80 and 443 to the NAS for the business website, so DSM's reverse proxy is reachable from the
internet. The time tracker's rule only lets Tailscale addresses (`100.64.0.0/10`) through; that, not DNS, keeps it
private.

## One-time setup

1. **GHCR package public.** After the first publish from `main`: GitHub → profile → Packages →
   `time-tracker-ai/web` → Package settings → Change visibility → Public. The NAS then pulls without logging in.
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
   `/volume1/docker/timetracker`, source: upload `deploy/compose.yaml`. Build and start.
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
8. **Certificate and DNS.** To do in step 7, part 2: a Let's Encrypt certificate via DNS-01 (decision 18) and an
   A record `timetracker.codeable.nl` pointing to the NAS's Tailscale address. No AAAA record: Tailscale's IPv6
   addresses (`fd7a:115c:a1e0::/48`) are not in the access profile.

## Updating

After a merge to `main` the new image is in GHCR within a few minutes. On the NAS, over SSH in the project folder:

```sh
sudo docker compose pull && sudo docker compose up -d
```

Container Manager's Build doesn't always pull a newer `latest`, so SSH is the reliable way.

## Building locally

From the repo root, for the NAS's platform:

```sh
docker buildx build --platform linux/amd64 --load -t timetracker-web web
docker run --rm -p 8080:8080 timetracker-web
```
