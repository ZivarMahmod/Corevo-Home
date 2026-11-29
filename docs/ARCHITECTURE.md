# Architecture and ownership

Corevo Home is a Tizen web launcher derived from Garage Home. Its launcher, optional integrations and local configuration have separate owners. It does not depend on a maintainer's household, server or TV.

## Components

| Source | Responsibility |
| --- | --- |
| `Corevo-Home-R2/source/home/launcher/app.js` | Home router, focus, app actions, settings, policy and integration |
| `index.html`, `style.css` | Launcher/app library, dialogs and full-screen-area layout |
| `kvarteret.js` | Scene lifecycle, activation and resource release |
| `naromrade-engine.js`, `naromrade-data.js` | Canvas renderer and generated fictional/local custom model |
| `bus-gps.js`, `transit.js` | Explicitly configured provider clients; no default geographic data |
| `daylight.js` | Solar calculation using optional configured coordinates |
| `quick-home.js`, `monitor-adapter.js` | Quick selection and read-only legacy runtime observations; app policy stays in `app.js` |
| `Vetro-kallkod/app/service/corevo-r3-settings.js` | Bounded, context-bound firmware picture settings and verified readback |
| `Vetro-kallkod/app/service/tv-settings.js`, `dashboard.js` | Read-only TV and network observations and the dashboard client of the R3 picture service |
| `Vetro-kallkod/app/service/r4-*.js`, `resources.js` | Runtime operations, shared configuration and resource observation |
| `tools/setup_home.py`, `config/` | Neutral settings, local wizard/validation and ignored owner config |
| `tools/preview.py` | Separate read-only preview origin; strips TV/backend authority |
| `map-source/`, `tools/regenerate_map.py` | Fictional model and validated owned-local model import |
| `tools/tv-home-router/`, `Vetro-kallkod/dock/` | Optional native owner/plugin, supervision and input/selector source |
| `server/`, `web/`, `corevo_mcp/` | Optional authenticated companion API/web/MCP |
| `server/dirigera.py`, `server/home_lights.py` | Optional hub/light API; no wired Home lamp UI |
| `Corevo-Home-R2/source/home/player/` | Optional separate Garage Player |

Bundled Vetro sources are build/reference dependencies, not instructions to overwrite a working installed Vetro version.

## Neutral configuration and data

Default settings contain no location, TV address, transit stops, GPS bounds/anchors, credentials or backend. The area view is off by default; opt into a fictional mock or own custom model. Its model has no geographic registration. Own-map import, optional weather/solar coordinates and supported transit settings are separate deliberate inputs.

The setup wizard writes ignored local JSON and generated Home settings. Preview uses only permitted non-control settings. Its labelled sample apps are not a real installed-app inventory, and its page is not screen mirroring.

Configured provider clients preserve real response semantics: unconfigured, loading, empty, omitted time, scheduled, predicted, cancelled, stale and failure are different states. GPS is disabled over mock/off models. Received positions are not simulated or extrapolated. If a feed omits observation time, it is not inferred from fetch time.

## Authority and runtime

The installed TV launcher reads apps through available Tizen/Vetro integration. The dashboard and companion read legacy labels, network and device information through `GET /tv-settings`. They use `/corevo/r3/settings` for picture capabilities, revision-bound writes and readback. A legacy settings POST returns HTTP 409. R3 owns writes for `backlight`, `contrast`, `sharpness` and `color`, subject to the server's verified device identity and selected profile. With the public defaults, these fields are read-only. [DEVICE-PROFILES.md](DEVICE-PROFILES.md) defines the reference and adaptation boundary.

Home can read settings from a compatible external `/corevo/api` runtime after an R3 read returns 404. Its external editor preserves that runtime's capability and revision format. An R3 write failure requires another read.

The companion uses an explicitly paired target and fingerprint. Its operation checks include authorization, CSRF, revision and replay handling. Reservations use a separate lease flow. Public revision checks and R3 context and setting revisions each protect a different boundary.

The installed launcher and configured direct public clients run on the TV. Optional backend/hub/media features need their own available host; the build computer is not an intrinsic Home dependency. HLS media availability does not prove Samsung screen capture.

## Performance

Still/eco mode caches static geometry, bounds optional activity and respects reduced motion. Full screen resizes the same canvas under the raster cap, without creating another app or data owner. Hidden scene resources are released. Hidden departure-card polling pauses during expanded area while explicitly configured visible GPS can remain relevant. Canceled/late replies cannot reactivate hidden work.

The 3D view is lightweight Canvas projection. Fictional model units/angles are not real compass or surveyed geography. Cache/resource budgets are not whole-TV performance guarantees.

## Native Home is separate

The native owner is intended to consume real Home input, first quick selection then full Home. Sensitive selections continue through Home's policy. Compatible plugin/native files, trust, old-owner handoff, input subscription and lifecycle must all agree.

Physical Home/standby acceptance remains unresolved for this public release. Running/capture status, FIFO, injected keys, real remote input and standby recovery are different evidence. [INSTALL-NATIVE.md](INSTALL-NATIVE.md) owns this manual setup and acceptance.

## Local state and distribution

Home selections use existing local namespaces. Personal configuration, custom local map input, server state, paired keys, signing material, hub credentials and media sources remain private/ignored. Neutral release artifacts contain the fictional model and no household source or owner connection.

The Home WGT contains the launcher. The native selector, Vetro service and dashboard, and Python companion run and ship separately.

See [FEATURES.md](FEATURES.md), [SECURITY.md](../SECURITY.md) and [LICENSES.md](LICENSES.md).
