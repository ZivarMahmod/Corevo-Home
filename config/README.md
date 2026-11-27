# Private per-installation Home configuration

The public **home.example.json** is neutral:

```json
{
  "runtime": "vetro-monitor",
  "tvIp": "",
  "place": null,
  "areaMode": "off",
  "transit": null
}
```

It contains no TV connection, place, stop, geographic registration, account or backend. The area view is off by default; the optional mock is fictional. Unconfigured weather/transit makes no provider request.

## Guided setup

From the repository root:

```sh
python3 tools/setup_home.py --wizard
```

Windows: `py -3 tools/setup_home.py --wizard`. The five steps choose preview/your TV, optional place/timezone, mock/off/custom area, optional own supported stops/GPS JSON and own service URLs. Custom map selection invokes the validated local map generator. It does not download a real map or install/sign anything on a TV.

The wizard writes ignored **config/home.local.json** and **Corevo-Home-R2/source/home/launcher/garage-config.js**. It refuses an existing output unless you explicitly add `--force` to replace your own settings. No password, certificate, paired key or service token is requested.

## Apply an existing local JSON

Copy the example to **config/home.local.json**, edit your choices, then:

```sh
python3 tools/setup_home.py --config config/home.local.json --force
```

This validates and replaces only the generated Home settings. Without `--force`, an existing generated file is protected. `npm run setup` uses the neutral example. Build after configuring with `npm run build`.

Local Home/GPS config must be regular JSON, at most 64 KiB. The setup tool refuses symlink input/output and unknown fields; no executable JS configuration is accepted as input.

## Accepted fields

| Field | Meaning and accepted value |
| --- | --- |
| `runtime` | `vetro-monitor` default or `corevo-r4` for the matching actual runtime. Selecting a name does not install its service. |
| `tvIp` | Empty for neutral/no LAN fallback, or your own RFC1918 LAN IPv4 address. This is not the Developer Mode Host PC IP. |
| `place` | `null`, or exactly `city` (1–80-character label), `lat` (-90…90), `lon` (-180…180). Explicitly enables location-based weather/solar use. |
| `areaMode` | `off` by default, `mock` to opt into fictional geometry, or `custom` for a separately imported own model. |
| `transit` | `null`, or the supported provider configuration below. |
| `timeZone` | Optional IANA-style timezone name supported by the TV; omit to use the device/system setting. This does not change the map. |
| `communityOrigin` | Optional own HTTP(S) origin with no path/query/credentials. The service must support the expected contract/access rules. |
| `publicBoardUrl` | Optional own HTTP(S) board URL, no credentials or secret query. |

Numbers must be finite JSON numbers, not booleans or strings. Unknown fields, URL credentials, secret query names and invalid values are rejected. These fields are **not** where companion Vetro credentials, fingerprints, hub tokens or signing profiles belong. Firmware-specific native picture capability is also server-owned: there is no client `deviceProfile` field. See [DEVICE-PROFILES.md](../docs/DEVICE-PROFILES.md); a launcher option cannot unlock those writes.

The read-only browser preview uses permitted map/place/transit settings but strips TV/backend authority. No app or guide menu grants a preview control of a real TV.

## Departures: deliberately select your stops

The included provider adapter is `ostgotatrafiken`. There is no default stop. A non-null transit object has:

- `provider`: exactly `"ostgotatrafiken"`.
- `stops`: 1–12 objects, each exactly `id`, `name`, `areaId`.
- Optional `gps`: `null`/omitted, or the advanced GPS object below.

Choose each provider **stop-area ID** from that operator's valid source. Do not guess a street/address or substitute a display name for the numeric ID. `areaId` is a positive integer up to 2147483647; that range check does not prove the provider recognizes it. `name` is your own label up to 80 characters.

`id` is a unique local map/control identifier matching `stop-[a-z0-9-]{1,48}`. If the custom map has a clickable stop point, use the same local ID there. That local identifier and the provider's numeric area ID serve different purposes.

The wizard can collect these values. Leaving transit null is a valid choice. Another provider needs a real adapter and endpoint/contract tests; changing the provider label alone is unsupported.

## GPS: custom model only

GPS registration is advanced JSON. Prepare a local file such as **config/gps.local.json**; the wizard can load it for a custom map, or put the object in `transit.gps` manually. No real registration example is bundled.

The object requires exactly:

| Field | Required value |
| --- | --- |
| `bounds` | Four finite numbers: `[south, west, north, east]`. Latitude within -90…90, longitude -180…180, strictly ordered; no date-line crossing. |
| `groupLineId` | Provider's positive integer operator group/line ID, up to 2147483647. Not necessarily the displayed line number. |
| `line` | Actual display line, 1–16 letters/digits/spaces/hyphens. |
| `width`, `height` | Matching custom map dimensions, finite 32…8192. Stay within the overlap of map-model and GPS limits. |
| `anchors` | Exactly three objects with `latitude`, `longitude`, `x`, `y`. Geographic points lie inside bounds, drawing points inside the map. Both triangles must be non-degenerate. |

Use three real, non-collinear geographic points matched to the exact same points in your own drawing. Wrong anchors can yield valid mathematics with incorrect placement. Confirm the feed's actual group and line; do not copy values from an unrelated installation.

Generate your model following [map-source/README.md](../map-source/README.md), set `areaMode: "custom"`, then configure GPS. Mock/off mode refuses configured GPS and does not overlay real locations over fictional geometry. Received vehicles are neither simulated nor extrapolated; source failure/old data must remain unavailable.

## Privacy and publication

Keep **home.local.json**, local GPS/map source, generated personal packages, signing profiles and device reports private. A generated custom `naromrade-data.js` is a local change to a tracked build input: do not accidentally commit household geometry in a public fork.

Before a neutral public build, deliberately restore the fictional model with `python3 tools/regenerate_map.py` and apply the neutral example, using `--force` only when replacing your own ignored settings is intended. Inspect package contents and run the public audit before upload.

TV-local runtime calls, optional companion configuration and hub pairing have separate trust boundaries. See [installation choices](../docs/SETUP-CHOICES.md), [installation](../docs/INSTALL.md) and [security](../SECURITY.md).
