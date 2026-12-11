# Roots Club web (players, phase 1)

Roots Club for players in any browser, mainly for iPhone (Safari 16.4+) and as an installable app
(«Compartir › Añadir a pantalla de inicio»). Same Supabase project, tables and RPCs as the Android app; every
rule stays on the server (RLS, RPCs). Static files only: HTML + ES modules + CSS, no build step.
supabase-js is pinned and loaded from jsDelivr: `@supabase/supabase-js@2.119.2` (`js/data-supabase.js`).

## What it does
- Sign in with Google (Supabase OAuth, PKCE) → «Antes de empezar» (14 or older, `confirm_minimum_age`) like Android.
- «Tus espacios»: my teams and my pending requests (cancel = `leave_team`), and «Arbitraje» when `my_referee_leagues`
  returns leagues (see below). If the person also has clubs or leagues, one line says those are managed in Android.
- «Tengo un código»: every kind of code, with the same RPCs as Android: team code → name + preferred number →
  «Pedir entrar» (`join_team`, a pending request); league team (`claim_league_team`: contact, phone, link one of my
  teams or a new one), league helper / referee (`join_league_helper` / `join_league_referee`), club coach / staff
  (`join_club_coach` / `join_club`), president / organiser handover (`claim_handover`). Clubs and leagues are then run
  from Android; the web says so.
- Join links: `?code=ABC-1234` (what the app shares) is kept across the sign-in (`sessionStorage`) and opens «Tengo un
  código» with it; a dead code says «Este enlace ya no sirve: pide uno nuevo». On Android phones, signed out: «Abrir
  en la app» (`rootsclub://join/…`) and «Descargar la app». Demo codes: `LIG-1111`, `CLB-2222`, `COA-3333`,
  `HEL-4444`, `ARB-5555`, `PRE-6666`, `ORG-7777` (expired).
- New version: a new `sw.js` waits; the page shows «Hay una versión nueva de la web» (Actualizar / Luego), never
  reloading an open acta. Bump `WEB_VERSION` (`js/logic/version.js`) and the cache name in `sw.js` together
  (tests check). `?demo=1&update=1` shows the banner.
- Team space: Inicio (próximo partido, Responder, Tus respuestas, Próximos días with Voy / Tarde + hora /
  No puedo + motivo, deadline respected), Calendario, a day (time, place + «Cómo llegar», kit, deadline, notes, my
  reply, counters and the call-up list), Equipo › Plantilla / Clasificación / Tarjetas, Dinero › Mis pagos.
- Mi agenda (all teams), Mis números, Mi cuenta (idioma, tema, cerrar sesión, «Borrar mi cuenta»).
- «Descargar para Android» on the sign-in screen and in Mi cuenta (see below).
- No realtime: data is read again when the app comes back to the front and with ⟳; a pending request is re-read
  every 20 s while «Tus espacios» is open (as Android does).

## Arbitraje (referee's live report, «acta»)
Referees can write the report from any browser (iPhone included), same rules and RPCs as Android
(`referee/MatchReportScreen.kt`, migrations 0043/0045/0047/0048/0056); nothing new in Supabase.
- `#/ref` «Mis partidos a pitar» (`my_referee_leagues`, `my_referee_fixtures`): today's matches, then the rest to play,
  then the refereed ones; league chips with several leagues; «Cómo llegar» and «Abrir acta» / «Ver acta».
- `#/ref/<fixture>` the acta (`league_report` + `league_report_periods` + `league_report_rules`,
  `league_report_events_list`, `referee_fixture_roster`, `league_report_mvps`): scoreboard with the running clock
  (halves or quarters, «45+2»), the phase button (`set_league_report_period`: Empezar / Descanso / 2ª parte or the next
  quarter / Final), «Gol» / «Amarilla» / «Roja» per side; the line dialog also takes «Gol en propia», «2ª amarilla»,
  scorer, assist and minute (a yellow to a booked player becomes his 2ª amarilla). Tapping a line edits or removes it
  (`update_` / `delete_league_report_event`). «Final» asks to confirm, then for the official MVP (skippable,
  `set_league_report_mvp`); the league validates the acta from Android as before.
- Fútbol sala leagues (`game_format` '5'): «+ Falta» per side and fouls per half on the scoreboard (5th = «la siguiente
  es doble penalti», 6th on = «Doble penalti (10 m)», also on each line), «Tiempo muerto» per side (one per half or per
  match, as the league says; off once used; the server's `league_report_timeout_guard` has the last word), and the
  2:00 countdown of a sending-off, ended early by an opponent goal.
- «Invitados» card (as Android's): per side «Invitados 1/2», «Añadir invitado» (Nombre 2–60 + optional Dorsal 0–99,
  `add_league_match_guest`, also before kick-off) and «Quitar» with confirmation (`delete_league_match_guest`: his
  goals and cards go with him; as an assist or MVP he is just taken off). The button is off with the reason once the
  side has the league's `max_guests`; a league with 0 says «Esta liga no admite invitados». Guests show in the line and
  MVP pickers tagged «Invitado» and can score, assist and get cards.
- An assistant, a validated acta or a match whose sides are unknown are read only (as Android).
- Sync: no realtime; the open acta is read again every 10 s (and on ⟳ / coming back to the front); the clock and the
  countdowns tick every second. Offline nothing is queued: a failed write shows «Sin conexión, no se ha guardado»
  with «Reintentar» (the same write again); a failed read says the acta may be out of date.
- Rules in `js/logic/referee.js` (ported from RefereeRules / LiveClock / LivePeriods / FutsalRules, tested in
  `tests/web.test.mjs`), screens in `js/referee-ui.js`. Demo: `?demo=1#/ref` (a F7 match being played, its league
  allowing 2 guests per team with one already added; a futsal one, no guests, with 6 fouls, a timeout used and a
  running sending-off); `&offline=1` makes every demo write fail as offline.
- Not on the web: the «Plantillas» tab, knockout penalties, the league's validate /
  correct / delete, −1′/+1′ (the report has no RPC to move its stamps; Android's report has no such buttons either).

## Votaciones (team and club votes, league votes, availability polls)
Same RPCs as Android (0057, all `security definer`); nothing new in Supabase. Players and delegates see and answer;
creating, closing and deleting stay in Android.
- Inicio: a card with what is still to answer («Tienes N votaciones abiertas», «Votación de la liga abierta: «…»»,
  «Consulta de disponibilidad sin responder: «…»» with «Votar» / «Responder») and, always, a «Votaciones» row.
- `#/t/<team>/votes`: open votes, «De la liga», closed votes (`votes_for('team', id)`). Tapping an option casts it
  (`cast_vote`, changed until it closes); bars with counts only when the server sends them (after voting, once
  closed, or to the creator / directiva); minimum turnout judged once closed; «Ver quién ha votado» (`vote_voters`)
  only when `sees_names`. «De la liga» (`my_league_asks()` of this team): the secret league vote is confirmed first
  and final (`cast_league_vote`); totals once closed; the poll takes Puede / No puede + a note ≤ 140
  (`answer_league_poll`), «Cambiar» while open.
- Rules in `js/logic/votes.js`, screens in `js/votes-ui.js`. Demo: `?demo=1#/t/t1/votes` (Sam Carter is a player,
  the team's directiva and the league delegate: every kind of vote and ask).

## Tarjetas y sanciones (card rankings and suspensions)
Read only on the web, same RPCs as Android (0059, all `security definer`); the rule (what a red, a double yellow or
the yellow limit cost, and what is served) lives only in SQL and Kotlin `CardSanctions`. Rules, changes, manual
sanctions and «Cumplida» stay in Android. A project without 0059 shows empty lists, never an error.
- Scope: a team linked to a shared league (`my_leagues`: a row of this team with its league team; first by name, the
  latest season first) reads the league (`p_league`, rivals included); else the team's own league matches
  (`p_team`, active season).
- `#/t/<team>/team?tab=cards` «Tarjetas» (next to Plantilla / Clasificación): «Sancionados» (pending only: name or
  «#n» when hidden, the team in a league, «Roja» / «Doble amarilla» / «N amarillas» / «Sanción de la directiva» ·
  «J9 vs Rival», «Le quedan N partidos», «Cumplidos 1 de 2», «Cambiada por la directiva…», the note), the rule line
  (`card_rules_for`), then the ranking (`card_players`: «🟨 n   🟥 n», my row outlined).
- Mis números: per team, «Amarillas acumuladas: X de N» and, with matches left, «Sancionado: N partidos» (red).
- Referee acta: `fixture_sanctioned` once per acta load; those players get a «Sancionado» chip in a «Sancionados» card
  and in the line / MVP pickers. A warning only: nothing is blocked.
- Labels and mapping in `js/logic/cards.js`, screens in `js/cards-ui.js`. Demo: `?demo=1#/t/t1/team?tab=cards`
  (Liga Local: Hugo Martín's red at J9 changed to 2 matches, 1 served; Bruno León's 3 yellows; Sam Carter 2 de 3;
  a hidden «#4» already served), Mis números, and `?demo=1#/ref/fx1` (CD Ribera's #6 flagged).

## Pachangas (open friendlies, 0060)
Same RPCs as Android (`open_match_by_code`, `request_open_match`, `leave_open_match`); nothing new in Supabase.
- Link `?pachanga=<CODE>` (case-insensitive): kept across the Google sign-in in `sessionStorage` (like `?code=`), taken
  off the address at start; signed out, the welcome screen says a pachanga is waiting; once signed in (and past
  «Antes de empezar») it opens `#/pachanga/<CODE>`.
- The match (title or «Pachanga», «Jue 18 dic · 20:30» in the viewer's zone, place + «Cómo llegar», «Organiza», «Plazas
  n/m», the price note and notes) and one state: «Solicitar plaza» → «Solicitud enviada…» + «Retirar solicitud»;
  «Tienes plaza ✅» (+ peto side) + «Ya no puedo ir» (confirm: the first reserve is told); «Estás en reserva (n.º X)»
  + «Ya no puedo ir» (confirm); «Esta vez no hay plaza»; organizer → «Gestiona la pachanga desde la app»; played →
  score by side + scorers; cancelled / unknown → «Esta pachanga ya no existe». When the server sends `players`: «Con
  peto amarillo» (yellow dot `#F5C400`), «Sin peto», «Sin asignar», «Reservas» numbered. A pending request is read again
  every 20 s. «Abrir en la app» (`rootsclub://pachanga/<CODE>`) only on Android phones.
- Rules in `js/logic/pachanga.js`, screen in `js/pachanga-ui.js`. Demo: `?demo=1&pachanga=7ACFD59B` (ask), `PEND2026`,
  `DENT2026` (in, peto), `RESV2026` (reserve n.º 2), `NOPE2026` (declined), `ORGA2026` (mine), `JUGA2026` (played),
  `BORR2026` (cancelled); add `&signedout=1` for the sign-in path, `&offline=1` for a network error.

## Run locally
```sh
node web/tools/make-config.mjs      # writes web/js/config.js from android/local.properties (git-ignored, values not printed)
node web/tools/serve.mjs            # http://localhost:5173/   (no dependencies; `npx serve web` works too)
```
- Live data: http://localhost:5173/ (sign in with Google; needs the redirect URL below).
- Demo data: http://localhost:5173/?demo=1 (also `&signedout=1`, `&age=1`, `&empty=1`). The demo only opens on
  localhost / 127.0.0.1 / *.localhost / *.test, or with a config built with `--allow-demo`; a production build on
  GitHub Pages never reaches it. Nothing is sent or saved in the demo.
- Tests (node, no browser): `node --test web/tests/web.test.mjs`
- Strings mirror the Android ones: `node web/tools/sync-strings.mjs` rebuilds `i18n/es.json` and `i18n/en.json`
  from `android/app/src/main/res/values-es` and `values` (list of keys in the script) plus `i18n/web-only.json`.

## Supabase settings the owner must add (Authentication › URL Configuration)
Nothing else changes in Supabase. The anon key is public by design; never commit `js/config.js` anyway.
- **Redirect URLs** (add all):
  - `https://marioprades.github.io/rootsclub-web/` (production, GitHub Pages)
  - `http://localhost:5173/` (local testing)
- **Site URL**: leave it as it is (the app always sends `redirectTo`, so the Site URL is not used by the web).
- **Google provider** (Authentication › Providers › Google): the web sign-in is the *redirect* flow, which needs the
  provider enabled with a **Client ID and Client Secret** of a Google OAuth client of type *Web application*. Check
  that this is the same web client whose id is `google.webClientId` in `android/local.properties` (Android uses it
  for the ID-token flow; it must also be listed under «Authorized Client IDs»). In Google Cloud Console that web
  client must have `https://<project-ref>.supabase.co/auth/v1/callback` under *Authorized redirect URIs* (it is
  usually there already if the provider was set up with a secret). If the provider only has the Android ID-token
  setup without a secret, web sign-in fails until the secret is added.
- **Borrar mi cuenta**: the web calls the Edge Function `delete-account` first, like Android. The function sends no
  CORS headers, so from a browser the call fails before being sent and the web falls back to `delete_my_account()`
  (same rules; Storage files of that person stay until removed by hand, as documented in
  `supabase/functions/delete-account/README.md`). To get the file clean-up from the web too, the function needs
  CORS headers (`OPTIONS` + `Access-Control-Allow-Origin` for the Pages origin) — not done here.

## Deploy (GitHub Pages: https://marioprades.github.io/rootsclub-web/)
All paths are relative, so it works under the `/rootsclub-web/` subpath.
1. `node web/tools/make-config.mjs` (production: no `--allow-demo`).
2. Copy the contents of `web/` **except** `tools/`, `tests/`, `README.md` and `android/version.example.json` to the
   root of the `rootsclub-web` repo (MarioPradEs/rootsclub-web), including the generated `js/config.js`.
3. Pages: deploy from the default branch, root folder. HTTPS is on by default (needed for the service worker).
4. After each deploy, bump `CACHE` in `sw.js` only if you want old offline copies dropped at once (it is
   network-first, so online users get new files anyway).

### «Descargar para Android» (as Friendly / MiLiga)
Next to the web, in the hosting repo (never in this repo; `web/android/*.apk` and `version*.json` are git-ignored):
- `android/version.json` = `{"versionCode":12,"versionName":"0.0.11","url":"https://marioprades.github.io/rootsclub-web/android/RootsClub.apk"}`
  (`web/android/version.example.json` is the template)
- `android/RootsClub.apk`
- optional `android/version-dev.json` for a test channel, read with `?channel=dev`.

The sign-in screen and Mi cuenta read it (cache-busted) and show «Roots Club 0.0.11 para Android · Descargar» with a
hint about allowing «instalar apps desconocidas». On iPhone they show «En iPhone usa esta web: Compartir › Añadir a
pantalla de inicio» instead. If the file is missing or invalid the block is hidden.

## Not mirrored from Android (phase 1)
Crests and photos (Storage, private bucket): a shield with initials in the team colour instead. Live match, MVP
votes, stats screens beyond «Mis números», staff in Plantilla, push notifications and reminders, attendance, team
switcher memory per device (the web remembers nothing but the language, theme and pending requests), clubs and
leagues, any staff/admin action (refereeing is on the web, see «Arbitraje»). Realtime: none (refresh on focus + ⟳).

## Files
`index.html`, `manifest.json`, `sw.js`, `css/app.css`, `js/app.js` (routes and screens), `js/ui.js` (HTML helpers),
`js/backend.js` (live or demo), `js/data-supabase.js` (the calls, mirroring `android/.../data/supabase`),
`js/data-fake.js` (demo), `js/referee-ui.js` (Arbitraje screens), `js/votes-ui.js` (Votaciones screens), `js/cards-ui.js`
(Tarjetas), `js/logic/*` (pure rules: replies, time, money, codes, mapping, android download, referee, votes, cards),
`i18n/*.json`, `tools/` (config, strings, local server), `tests/`. `docs/*.png` are screenshots of the demo.
