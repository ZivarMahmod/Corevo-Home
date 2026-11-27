# Choose your own installation

Corevo Home is a launcher first. Optional live services are separate choices, not prerequisites for trying or modifying the launcher. The area view is off by default. The optional fictional mock has no relationship to a real neighbourhood, home or geographic coordinate.

## Installation path

| Step | Choose or provide | Skip it when | Check before continuing |
| --- | --- | --- | --- |
| 1. Package or source | Ready-built unsigned WGT from Releases, or source for preview/customization | Skip source tooling when installing a downloaded neutral package | Verify package checksum; source preview needs Python 3.12+. |
| 2. Identify your equipment | Exact TV model, Tizen/firmware, computer OS, existing installation/signing route | Preview only | Determine declared compatibility and device-specific unknowns. |
| 3. Configure Home | `python3 tools/setup_home.py --wizard`, or edit the local JSON | Neutral build: use `npm run setup` | Review chosen options; keep local settings private. |
| 4. Area view | Off by default; choose mock or import your own local model | Leave off for the simplest launcher | The scene is labelled fictional/custom correctly; no unrelated geometry is assumed. |
| 5. Weather/solar | Optional own city label and coordinates | You do not want location-based features | No place means no weather request; manual appearance remains usable. |
| 6. Departures | Supported provider and own stop IDs/names | You do not need transit | Stop names and unconfigured/loading/empty/stale/error states are truthful. |
| 7. Bus GPS | Advanced JSON: group/line, bounds, three anchors and matching custom geometry | Mock/off map, or departures alone | Received positions use your own map registration. |
| 8. TV installation | Developer route, suitable signing identity, signed Home WGT | Browser preview only | Installed ID/version, actual screen, navigation and saved choices match. |
| 9. Native Home | Compatible Vetro/root host, trust decision and separate native files | Ordinary launcher app is enough | Test actual Home from another app, then after waiting/restart/standby. |
| 10. Optional services | Own server, hub or permitted media | TV-local launcher meets your needs | Test the actual chosen service; samples are not connected devices. |

The wizard writes ignored `config/home.local.json` and generated launcher configuration. It asks about preview/TV, optional location, mock/off/custom area, optional supported stops and own service URLs. GPS uses an advanced local JSON registration, which the wizard can optionally import for a custom map. It does not discover an address, download real buildings, obtain provider access, grant trust, install services or sign/install on a TV. See [INSTALL.md](INSTALL.md) and [config/README.md](../config/README.md).

## Capabilities and hosts

| Capability | Included implementation | What you provide | Host needed during use |
| --- | --- | --- | --- |
| Home/app library | Tizen launcher and runtime integration | Compatible TV and installation | TV; browser preview needs its preview process. |
| Fictional 2D/3D | Local Canvas model and renderer | Nothing geographic; keep or turn off | TV. |
| Own area | Validated local model import | Own geometry and any required data notices | TV after building it into Home. |
| Weather | Open-Meteo client | Explicit optional coordinates and Internet | Public provider; no Corevo server. |
| Solar theme | Local solar calculation | Optional coordinates and correct clock | TV. |
| Departures | Östgötatrafiken adapter | Own valid stop-area IDs | Public provider and Internet. |
| Bus GPS | Östgötatrafiken adapter and affine projection | Group/line, bounds, three non-degenerate anchors and a matching custom model | Public provider and Internet. |
| Other transit operator | Adapter seam and tests | Implement/validate its payload adapter and permitted endpoint | That operator or your adapter host. A city label alone does not add support. |
| Native quick selection | Corevo plugin/native source and packaging | Compatible Vetro/root host, manual installation and physical acceptance | TV-native services. |
| Bluetooth audio shortcut | Opens TV-owned panel when supported | Correct native panel/app for the TV; pair in that panel | TV; model-specific. |
| Companion web remote/accounts | Python server and web source | Own host, first-owner setup and deliberate TV pairing | Your server. |
| DIRIGERA lamps | Optional backend API | Own hub, pinned certificate and private paired credentials | Your server/hub. No wired TV lamp UI in this release. |
| Garage Player | Separate unsigned Player | Own permitted media/channels and suitable signing | TV and selected media source. |
| Companion video/HLS | Configured media input | Authorized source/producer | Its producer/server; not general Samsung screen mirroring. |
| Community/public board | Optional own origins | Compatible service and access policy | Your own service. No owner's backend is supplied. |

## Your place and your model are separate

Weather coordinates affect weather and solar appearance. They do not download buildings, select stops or configure GPS. The fictional model has no geographic registration. Import your own local model only if wanted; [map-source/README.md](../map-source/README.md) defines the contract.

GPS needs the same registration as the custom map. It is disabled for mock/off mode. Do not overlay live geographic positions on invented geometry or substitute simulated buses after a provider failure. Keep exact household details out of public forks/screenshots.

## Compatibility is per device

| Evidence | Meaning |
| --- | --- |
| Manifest minimum: Tizen 6.0 | Declared installation floor, not universal model/firmware support. |
| JavaScript build target: Chromium 76 | Language/runtime target; not a hardware performance guarantee. |
| Automated/browser/native build tests | Evidence for the exercised software paths and fixtures. |
| Garage Home upstream's tested hardware | Useful upstream context, not acceptance of this modified distribution on that TV. |
| Your installed TV, real remote and wake tests | Required evidence for your own installation. Physical global Home and standby/wake remain unaccepted for this public release. |

Use [AI-INSTALLER.md](AI-INSTALLER.md) when an assistant helps. It must ask about your setup and check current upstream instructions rather than copy another owner's model, IP, certificate or root assumptions. Advanced native setup currently depends on a compatible Tizen .NET 3.1 runtime; its legacy support status matters. [INSTALL-NATIVE.md](INSTALL-NATIVE.md) describes the boundary.
