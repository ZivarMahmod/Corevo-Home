# Features and runtime requirements

Corevo Home is a configurable Samsung Tizen launcher derived from Garage Home. Preview, ordinary TV installation, root-powered controls and global Home ownership are separate layers. Enable only what you need; [SETUP-CHOICES.md](SETUP-CHOICES.md) lists the installation path.

## Launcher capabilities

| Feature | Behaviour | Requirement or limit |
| --- | --- | --- |
| Home/app library | Installed apps, favourites, categories, search, app information, ordering and retained choices. | Real inventory comes from Tizen/Vetro; preview apps are labelled examples. |
| Remote navigation | Existing directional/OK/Back navigation, visible focus, dialogs and focus restoration. | Native panels and third-party apps keep their own navigation. |
| Setup guide | Setup status and links into existing settings; guided local configuration via `tools/setup_home.py --wizard`. | This is not automatic device rooting, signing, credential enrolment or installation. |
| Optional area | Off by default; opt into a fictional mock or owned local model import. | No real area, address, building dataset or geographic registration is bundled. |
| 2D/3D | Overhead projection or last isometric angle, with saved choice. | Lightweight Canvas projection; not a photorealistic/WebGL city. |
| Full-screen area | Expands the same canvas; overview action/Back returns to Home. | Keeps the existing scene and resource budget. |
| Camera/framing/zoom | Four angles, reference/route framing and bounded zoom. | Fictional scene/model units do not claim geographic accuracy. |
| Weather | Open-Meteo conditions/forecast when configured; valid weather can affect the illustration. | Optional explicit place and Internet; no default requests or sensor claim. |
| Solar appearance | Natural daylight colours gradually darken toward black at night using configured coordinates. | No coordinates means no claim of local sunrise/sunset; manual appearance remains available. |
| Appearance/accessibility | Themes, backgrounds, density, larger text, quick-control choices and reduced motion. | Some shared settings need compatible Corevo runtime extensions; monitor fallback can save appearance locally. |
| Ambient | Idle background/clock presentation. | It changes Home output, not every app or guaranteed hardware panel brightness. |
| PIN/app policy | Configured restrictions and Home-owned validation of quick selections. | Native labels alone grant no authority; Home enforces its policy. |
| Common TV controls | Supported actions/settings, app management and resources. | Requires actual runtime capabilities; firmware-specific R3 picture writes default to read-only without a trusted server profile. See [device profiles](DEVICE-PROFILES.md). |
| Bluetooth shortcut | Opens the supported TV Bluetooth audio panel. | Pairing occurs in Samsung's panel; panel IDs/devices vary by model. Not automatic pairing. |

No app icon grants a subscription or installs the third-party app. No channels, playlists, account or private sales/kiosk module are supplied.

## Explicit optional live data

| Integration | Included | Required configuration |
| --- | --- | --- |
| Departures | Östgötatrafiken adapter with scheduled/predicted/cancelled/missing-time/empty/stale/error states. | Provider plus your own valid stop IDs/names; no default stops. |
| GPS positions | Received provider positions, bounded projection and freshness; no simulation/extrapolation. | Supported provider, own group/line/bounds/anchors and matching custom map. Off for mock/off area. |
| Another provider | Adapter seams and tests for extension. | A real provider-specific adapter/endpoint and validated contract; changing a city label is insufficient. |

Unconfigured clients make no provider request or polling timer. Configured GPS uses nominal 10-second foreground reads; departures nominal 30-second foreground reads. Timeouts, cancellation and bounded backoff prevent hidden/failed work from running continuously. Old/failed GPS is hidden; late responses cannot restart abandoned work. A provider without an observation timestamp must not acquire an invented one: fetch time is fetch time.

Custom geographic registration may be approximate. Match it to your source and test actual positions; rendered coordinates do not establish surveyed accuracy. Public endpoints and Internet availability remain outside this project.

## Resource behaviour

The scene defaults to still/eco mode. Unchanged updates do not continuously redraw it. The eco raster cap remains 1440 × 810, including full screen. Hiding/leaving the scene releases raster/cache; return recreates it. Expanded area pauses the hidden departure card while a configured visible GPS view may remain relevant.

These are bounded source behaviours, not a total CPU/RAM or smoothness guarantee on every TV/firmware.

## Compatibility evidence

| Layer | What is known | What remains device-specific |
| --- | --- | --- |
| Manifest | Declares Tizen 6.0 minimum. | Installation permission, certificates and firmware support. |
| JavaScript build | Targets Chromium 76. | Actual engine rendering/performance/native APIs. |
| Automated tests | Exercise launcher, configuration, provider contracts, browser projections and native software seams with labelled fixtures. | Physical remote, actual device panels, real hub pairing and wake. |
| Upstream Garage Home | Its own current documented reference hardware/requirements. | Modified Corevo compatibility is not inherited as physical proof. |
| Public Corevo release | No universal hardware/physical Home acceptance is claimed. | Verify your exact TV and chosen modules. |

Use [AI-INSTALLER.md](AI-INSTALLER.md) to collect model/Tizen/firmware, signing and installation facts without copying another owner's setup. The optional R3 native picture adapter has one narrow named reference profile; [DEVICE-PROFILES.md](DEVICE-PROFILES.md) gives its exact model/firmware, server-only identity gate and adaptation procedure. This is not a universal or family-wide tested-device claim.

## Optional native Home and controls

The intended global Home flow is first real Home press from another app → Corevo quick selection, second → full Corevo Home. The source includes plugin/native software paths. **Physical Home routing and standby/wake are not accepted as working for this public release.** A PID, capture flag, software injection or FIFO test does not prove the physical subscription.

Install only through [INSTALL-NATIVE.md](INSTALL-NATIVE.md) on a compatible Vetro/root host. It uses a legacy Tizen .NET runtime, separate files, trust decision and old-owner handoff. Ordinary launcher use does not require this native step.

## Optional companion, hub and Player

The companion `server/`, `web/` and `corevo_mcp/` provide source for authenticated accounts/remote access and supported services. They need a separately configured host, deliberate pairing and private credentials. Home itself does not require that server merely to launch apps/render its UI.

`server/dirigera.py`, `server/home_lights.py` and `tools/pair_dirigera.py` provide a DIRIGERA backend with pinned certificate/private token and authenticated requests. **Home does not call a wired lamp-control UI in this release.** Backend tests do not prove physical lamp control.

Garage Player is a separate unsigned app; configure only permitted media yourself. Companion HLS is a configured media source, not general Samsung screen mirroring.

## Source ownership

- Launcher: `Corevo-Home-R2/source/home/launcher/`.
- Fictional/custom local model: `map-source/`, `tools/regenerate_map.py`.
- Setup/unsigned builds: `tools/setup_home.py`, `tools/build_widgets.py`, `tools/build_player.py`.
- Optional plugin: `tools/tv-home-router/`.
- Optional native selector: `Vetro-kallkod/dock/`, target `netcoreapp3.1`.
- Runtime collaborators: `Vetro-kallkod/app/service/`.
- Optional services: `server/`, `web/`, `corevo_mcp/`, `media/`.

See [licenses](LICENSES.md), [architecture](ARCHITECTURE.md) and [troubleshooting](TROUBLESHOOTING.md).
