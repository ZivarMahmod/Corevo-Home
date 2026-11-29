# Development and verification

Use **Node.js 20+** and **Python 3.12+**. Work from the repository root. The maintained JavaScript target is the TV's Tizen 6 generation engine, Chromium 76; a modern browser passing is not proof of TV compatibility.

## Set up

```sh
npm ci --ignore-scripts
npm run setup
npm run preview
```

The preview is http://127.0.0.1:9082/. Python-only startup is `python3 tools/preview.py`, or `py -3 tools/preview.py` on Windows. It has no TV authority; sample apps are labelled. Public provider requests and automated test fixtures are distinct sources.

Guided setup is `python3 tools/setup_home.py --wizard` (Windows: `py -3`). It writes ignored `config/home.local.json` plus generated Home settings. Keep unchosen services null/off. Private local configuration belongs in that ignored file, never source defaults. Apply it with `python3 tools/setup_home.py --config config/home.local.json --force`. Do not use a personal signed WGT as the public configuration donor.

## Checks

```sh
npx playwright install chromium
npm test
npm run test:home:browser
```

`npm test` includes the Canvas test in `naromrade-live.test.cjs`. `npm run test:home:browser` exercises the integrated Home UI in Chromium. Install Chromium before either command. On Linux, use `npx playwright install --with-deps chromium` when system dependencies are also needed. The tests use isolated origins and controlled inputs.

On Windows run `npm run test:home` and `npm run test:home:browser` for the portable launcher. The plugin supervision fixture uses TV/POSIX paths and runs in the Linux CI job. The private publisher-policy permission test is POSIX-only; ordinary public audits, setup and WGT builds run on both operating systems.

The optional server and web-remote tests require Python dependencies before running. On Linux/macOS:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r server/requirements.txt
python -m unittest discover -s server/tests -v
python -m unittest discover -s tools -p 'test_*.py' -v
COREVO_TEST_PYTHON=.venv/bin/python npm run test:web
```

On Windows create the venv with `py -3 -m venv .venv`, install/run using `.venv\Scripts\python.exe`, and set PowerShell `$env:COREVO_TEST_PYTHON='.venv\Scripts\python.exe'` before `npm run test:web`. Use the same interpreter in which you installed dependencies. `npm run test:server` is the convenience alias. Run relevant focused checks first, then the affected integrated browser/build checks. Preserve failures and state whether a check used fixtures, a public API or actual hardware.

## Build

```sh
npm run build
python3 tools/build_player.py --destination dist
```

`python3 tools/build_widgets.py --destination dist` builds Home by default. `--home-only` explicitly selects the same path. The builder defines the Home payload in one explicit input list and checks that required files exist. The advanced `--legacy-vetro` path requires the corresponding native inputs and also builds the historical Vetro artifacts and catalog. Choose at most one of the two flags.

Home and optional Player outputs are **unsigned** WGTs. The Home widget carries the launcher and its declared runtime assets and notices. Vetro service/dashboard and companion updates have separate deployment paths.

For an auditable committed release, use the full clean HEAD:

```sh
python3 tools/build_widgets.py --home-only --destination dist --source-revision FULL_COMMIT
```

The builder rejects a dirty or mismatched source revision. Use a literal reviewed full commit in place of `FULL_COMMIT`. Keep `dist/` and per-device generated files out of commits.

## Map source

```sh
python3 tools/regenerate_map.py
```

The default model is wholly fictional and is regenerated offline from `map-source/`; it contains no real-area snapshot or geographic coordinates. For your own local model, follow [map-source/README.md](../map-source/README.md) and use `python3 tools/regenerate_map.py --config map-source/own-map.local.json`. Keep that local source private/ignored; run without `--config` to restore the mock before a neutral release. Do not hand-edit generated JS as the only source of truth. Any imported third-party data retains its own license/attribution. Weather location does not generate buildings, select stops or configure a GPS transform. GPS requires explicit provider configuration and a matching custom map; mock/off mode stays inactive.

## Native component

With a suitable installed .NET SDK and targeting support:

```sh
python3 tools/build_native.py
python3 tools/package_native.py --destination dist
```

The optional native build defaults to the Home selector. `--home-only` explicitly selects it and `--legacy-vetro` also builds the historical TV-state component. The runtime target is `netcoreapp3.1` for compatible Tizen devices. The package helper copies an explicit runtime/resource set and license notices, creates hashes, and builds the separate text plugin. Read [INSTALL-NATIVE.md](INSTALL-NATIVE.md) for compatibility, trust and device installation.

## Release checks

Before publication: restore the fictional model and neutral configuration, run the public-content audit, build from fresh source, inspect every archive/manifest, check license inclusion and scan the complete Git history being pushed. Verify that the default UI makes no location/transit requests, that configured clients stop when hidden and that mock/off mode cannot display live GPS. Keep fixtures/screenshot examples fictional and neutral. Publish only release artifacts rebuilt from public configuration; private TV packages and screenshots can contain account or household data.

After a TV install, independently verify identity/version, installed bytes, saved settings and visible flows. Test the physical Home button from another app, quick selector then full Home, and restart/standby separately. Currently those acceptance requirements remain unresolved; do not relabel software injection or `running:true` as a pass.

See [architecture](ARCHITECTURE.md), [security](../SECURITY.md), [contributing](../CONTRIBUTING.md) and [licenses](LICENSES.md).

Vendor/license/data bytes are preserved by .gitattributes; map regeneration explicitly writes UTF8/LF on every platform. This keeps published license/data hashes reproducible.
