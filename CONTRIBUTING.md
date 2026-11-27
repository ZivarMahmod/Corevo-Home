# Contributing

Use the latest public source and read [DEVELOPMENT.md](docs/DEVELOPMENT.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md) and [LICENSES.md](docs/LICENSES.md) first. Home is derived from Garage Home under PolyForm Noncommercial 1.0.0; existing component licenses and notices remain in force.

Keep changes focused on the active owner of the behaviour. Reuse Home's router, focus, state and app-policy checks. Do not add another launcher, a parallel click controller, an unlabelled demo fallback or a CSS layer hiding broken behaviour. Keep JavaScript compatible with the maintained Tizen 6/Chromium 76 target.

Use neutral examples and a narrow file set. Do not commit local configuration, tokens, playlists, private map annotations, certificates, built private WGTs, personal TV screenshots or runtime data. Keep public map sources reproducible and preserve ODbL attribution. Existing signing/app identities must remain stable during upgrades.

Run the relevant focused checks, then the integrated browser/build checks. PRs should explain the observable change, why it is needed, how it was checked and what remains unverified. Label fixture/test data and distinguish a real provider reply from a hardware result. Do not publish someone else's screenshots or test a change on another person's TV without authorization.

A global Home or native-input change needs real remote tests from another app, first quick selection then full Home, plus separate restart/standby checks. FIFO delivery, injected keys and `running:true` alone do not satisfy that. An accepted installation request does not prove the expected version is visible.

For bug reports provide version, reproducible steps, expected/actual behaviour and sanitized errors. Use [SECURITY.md](SECURITY.md) for sensitive issues. Do not include credentials or household details in public reports.
