# Roadmap

## Goal

Track working time in a web app and a mobile app that stay in sync, replacing the current Excel sheet.

## Phases

| Phase | What | Storage |
|---|---|---|
| 1 | React web app (Vite + TypeScript), hosted on the NAS | Browser localStorage |
| 2 | Spring Boot backend (Java) with REST API and PostgreSQL on the NAS; every device keeps its data and stays in sync with it right away (decisions 19–25, 27–29) | Device + database |
| 3 | User accounts and authentication, only once someone besides the owner uses the app (decision 17) | Database |
| 4 | Phone: installable web app (PWA) first; whether a native app is still needed is decided later | Device + database |

## Next steps

1. ~~Requirements from the current Google Sheets workflow~~ → [requirements.md](requirements.md)
2. ~~GitHub remote, rebase merge only~~
3. ~~Clickable UI prototype~~ → [prototype/index.html](prototype/index.html); findings in [requirements.md](requirements.md)
4. ~~Gherkin specs for the Must stories~~ → [specs/](../specs)
5. ~~Scaffold the web app, `CLAUDE.md` commands, data model, CI, agent definitions~~ → [web/](../web),
   [data-model.md](data-model.md), [.claude/agents/](../.claude/agents)
6. ~~First story through the full spec → plan → TDD flow, ending in a PR~~ → labels (US-04), PR #13
7. ~~Deploy to the NAS, reachable over Tailscale only: Dockerfile, nginx, compose file, reverse proxy,
   `timetracker.codeable.nl` pointing to the NAS's Tailscale address, and a certificate via DNS-01 (decisions 17, 18)~~
   → [deploy.md](deploy.md), PRs #47–#50
8. Backend and sync on the NAS, once the Must stories work on the laptop (decisions 19–25, 27–29)
   - ~~PR 1: decisions 26–29, sync story US-24, backend agent, sync specs~~ → #56
   - ~~PR 2: backend skeleton, images in CI, backend and PostgreSQL on the NAS~~ → [deploy.md](deploy.md#adding-the-backend)
   - ~~PR 3: sync API (store changes, pull since a sequence number), sync specs on Cucumber-JVM~~ →
     [data-model.md](data-model.md#sync-api)
   - ~~PR 4: the web app syncs (queue, catch up, first sync, sync status)~~ →
     [data-model.md](data-model.md#storage-in-phase-1), [requirements.md](requirements.md#sync-us-24)
   - ~~PR 5: nightly `pg_dump`~~ → [deploy.md](deploy.md#backup)
   - ~~PR 6: live updates over SSE~~ → [data-model.md](data-model.md#sync-api)

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Start with a web app on localStorage, add the backend later | Get something usable quickly; learn the domain before building the server |
| 2 | Data access behind a repository interface | Swap localStorage for the API in phase 2 without touching the UI |
| 3 | Client-generated UUIDs | Web and mobile can create records offline without ID conflicts |
| 4 | `createdAt`, `updatedAt`, `deleted` on every record | Needed to detect changes and to sync deletions |
| 5 | Store moments in UTC (ISO 8601); time entries also store their IANA time zone and are shown in it | UTC avoids time zone bugs between devices and maps to Java `Instant`; the stored zone keeps entry times from shifting when travelling |
| 6 | No AI features in the app | Owner's choice; AI is used to build the app, not inside it |
| 7 | Branch and PR per feature | Reviewable history; every change is approved |
| 8 | Conventional Commits | Consistent, scannable history; enables changelog tooling later |
| 9 | Every commit builds and passes all tests | `git bisect` and reverts stay reliable |
| 10 | Rebase merge, no squash | Linear history that keeps each meaningful commit |
| 11 | No GitHub branch protection on `main`; rely on the `CLAUDE.md` rule | Branch protection on private repos requires a paid plan |
| 12 | Spec-driven development: requirements → Gherkin specs → plan → TDD | Specs act as guardrail for AI-written code; examples are easier to review than code |
| 13 | Domain rules as executable Gherkin in `specs/`, shared by web and backend | Same behaviour provably in phase 1 and phase 2, which matters for sync |
| 14 | Implementation never changes specs or existing tests to make them pass | Prevents an AI from "fixing" the test instead of the code |
| 15 | Host on the owner's Synology NAS with Docker: nginx now, the backend later, in one compose file | Containers already run there; one mechanism for both phases |
| 16 | The app lives at `https://timetracker.codeable.nl` (own subdomain, not a path) and keeps that address | localStorage and cookies are per origin: no sharing with other apps, and data is not lost by moving; DSM's reverse proxy routes by host name; the backend can use `/api` on the same origin without CORS |
| 17 | The app is reachable over Tailscale (VPN) only, from the first deploy on: `timetracker.codeable.nl` points to the NAS's Tailscale address, and its rule in DSM's reverse proxy only lets Tailscale addresses (`100.64.0.0/10`) through; no login until someone besides the owner uses the app | Only the owner uses the app, and every device does so over Tailscale (work laptop, phone, NAS); no login code to secure; it keeps the address of decision 16. The router forwards 80 and 443 to the NAS for the business website, so DNS alone would not keep the app private: the access profile does |
| 18 | The certificate comes from Let's Encrypt via DNS-01 in DNS alias mode: a CNAME for `_acme-challenge.timetracker` points to a free zone at dynv6, which has an API; acme.sh on DSM renews it and imports it with a temporary admin, and a failed renewal is emailed | HTTP-01 needs a server reachable from the internet; DNS-01 works behind the VPN and keeps the own domain. Yourhosting (DNS of `codeable.nl`) has no DNS API and `dedyn.io` (deSEC) took no new names; the owner chose a free zone over a paid domain, so a failing renewal must be noticed |
| 19 | Offline-first: every device keeps its data in localStorage and sends a change to the backend right away; changes made offline wait in a queue | The app keeps working when Tailscale or the NAS is away; the data model is ready for it (decisions 3, 4) |
| 20 | Live sync: the backend tells the connected devices that something changed with Server-Sent Events; a device then pulls every change since the last sequence number it knows, as it also does on opening and after reconnecting. The tabs of a browser share one localStorage: a tab shows what another tab stored on its `storage` event, and a Web Lock lets one tab at a time run a sync cycle | The owner wants web and phone in sync right away; changes go up over REST, so a one-way channel is enough; SSE is plain HTTP and the browser reconnects by itself; with one way for data to come in, a missed event does no harm. A phone app in the background gets no events and catches up when opened. Tabs share the sequence number, so one tab's sync would hide the changes from the others; two cycles at once could send an older queued version after a newer one, which then wins |
| 21 | Conflicts: per record, the change that reaches the backend last wins; the backend numbers every change | One user, so real conflicts are rare; sequence numbers don't depend on device clocks |
| 22 | PostgreSQL in the same compose file, Flyway migrations, Testcontainers in tests; a nightly `pg_dump` into a folder that Hyper Backup covers; every container gets a memory limit, set by measuring: backend 320 MB with a heap of 128 MB, PostgreSQL 192 MB, nginx 64 MB, after measuring on the NAS on 2026-11-29 (figures in `deploy.md`), and the backup 32 MB; measured again on 2026-12-03 with synced data, live updates and the backup, all well within their limits, which stay | A real database that matches production in tests; the backup reuses the NAS's own backup; the NAS (DS1819+, 4 GB) also runs Home Assistant and Z-Wave, which the time tracker must never crowd out |
| 23 | A narrow backend first: it stores and syncs records and checks their shape; domain rules (billed hours, balance, overlaps) stay in the web app until the backend has to check or compute them | The goal of phase 2 is sync; the Java domain follows when needed, while the shared sync specs run on Cucumber-JVM from the start (decision 28) |
| 24 | Java 25 (LTS), the current Spring Boot and Maven; the code lives in `backend/` next to `web/` | Web and backend share `specs/` and the data model; CI gets a second job |
| 25 | The first sync of a device uploads all its local data | Client-generated UUIDs don't collide, so nothing entered before the backend is lost |
| 26 | Backend code is written by the agents and reviewed by the owner, a Spring Java developer | The owner learns Claude Code by steering and reviewing, and judges the Java from experience |
| 27 | Spring MVC with virtual threads, Spring Data JDBC, Actuator for health only; packages per feature (`label`, `entry`, `sync`, …), each with at least an `api` and a `domain` sub-package, persistence in `domain`; DTOs are records, entities are mutable classes with chained setters; Lombok only for `@Slf4j`, `@RequiredArgsConstructor`, `@Builder`, `@Getter`, `@Setter` and `@Accessors(chain = true)`, the rest is disallowed in `lombok.config`; constructor injection only; MapStruct maps DTOs and entities, one mapper per feature in `api`, and an unmapped target fails the build; `api` may use `domain`, never the other way round; the shape of a record is checked with Bean Validation; errors are `ProblemDetail` responses | Flat records need no JPA; SSE works with `SseEmitter`, no WebFlux needed; feature packages keep a feature in one place while the API stays apart from the logic; the Lombok set is the owner's, limited so hidden code such as `@Data` stays out |
| 28 | Tests: Cucumber-JVM for the shared specs, `@SpringBootTest` with Testcontainers, `@WebMvcTest` slices, AssertJ; Spotless with Palantir Java Format in CI | The same specs as the web app (decision 13); a real PostgreSQL in tests (decision 22); one format, checked on every commit |
| 29 | Records keep the device's UUID as primary key and the device's `createdAt` and `updatedAt`; the server only sets the sequence number, from one PostgreSQL sequence shared by all tables. Entities implement `Persistable` with a transient `persisted` flag, set by Spring Data's `AfterConvertCallback` and `AfterSaveCallback`; a change loads the record first and is stored with `save()`. Every write transaction first takes a PostgreSQL advisory lock, so writes run one at a time. No `@Version`, no auditing annotations | With a known id, `save()` would otherwise update a new record; `createdAt` belongs to the device (decision 4), so it can't mark new records; loading first leaves room for domain rules that compare old and new (decision 23). Numbers are handed out before commit, so without the lock a device could see 11 before 10 commits and miss 10 for good; the lock also stops a retried request from inserting twice. Last write wins (decision 21), so optimistic locking would reject exactly the changes that should win |
