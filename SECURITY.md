# Security and private configuration

Corevo Home can interact with privileged TV services when deliberately installed and configured. A public source release is not a security certification or a guarantee that every TV/firmware is supported.

## Trust boundaries

- The browser preview has no physical TV authority. It runs on loopback with sample app tiles and a restricted public-data connection policy.
- The installed Home app can use TV-local Vetro. Native/root plugins have substantial device privileges; inspect their source and follow the explicit trust/handoff guide before enabling them.
- The optional companion server owns authentication, roles, exact-origin/CSRF checks, target identity and operation records. Reservations have a separate control-lease flow. Direct commands use the checks defined for that operation.
- Development mode refuses physical TV credentials. Stable TV access requires the explicit Vetro URL, paired credential and expected fingerprint together. Pairing/configuration is separate from public preview access.
- Keep Vetro and companion access on a trusted private network. LAN HTTP is not encrypted transport. Do not expose their ports directly to the Internet or broadly relax origin/access rules.

## Secrets and household data

Keep signing profiles/private keys, passwords, paired Vetro keys, hub tokens, bootstrap tokens, playlists and runtime databases outside Git. Generated Home configuration, `.env`, `.corevo/` and local JSON are private deployment material, not release inputs. Never embed privileged keys in JavaScript, query strings, issue bodies or screenshots.

The public package contains neutral example configuration and public map geography. It excludes the private kiosk/sales module and household marker. If you configure weather coordinates, the public weather provider receives the coordinates needed for that request. Traffic providers receive normal network requests. Read provider terms for your use.

Back up original author profiles/settings before upgrades. Do not uninstall or change identity to bypass a signature failure. Staging native files does not authorize enabling a plugin or replacing an existing Home owner.

## Reporting a problem

Use GitHub's private **Report a vulnerability** option if available. Otherwise open a minimal issue asking for a private reporting channel, without exploit details or sensitive files. Include the affected version, component and a sanitized description. Never upload certificates, tokens, raw app storage, household addresses or unreviewed device dumps.

If a real secret has been published, revoke/rotate it promptly. Deleting the visible file does not remove it from Git history, clones or logs. Coordinate any necessary history cleanup separately.

Physical Home routing and standby/wake remain unresolved acceptance items; do not report native status flags as proof that the real remote works. See [installation](docs/INSTALL.md), [native setup](docs/INSTALL-NATIVE.md) and [troubleshooting](docs/TROUBLESHOOTING.md).
