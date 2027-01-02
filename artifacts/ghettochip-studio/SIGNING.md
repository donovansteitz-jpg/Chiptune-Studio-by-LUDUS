# Desktop code signing

The release workflow runs unsigned by default. It signs builds only when the
repository secrets below exist. Missing secrets never fail a build.

## Windows

Add these repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `WINDOWS_CSC_LINK` | Base64 of your code-signing `.pfx` file, or a path to it |
| `WINDOWS_CSC_KEY_PASSWORD` | Password for the `.pfx` file |

`electron-builder` signs the app and the NSIS installer when both values are
present. Without them, Windows shows a SmartScreen warning on first launch.

## macOS

macOS signing and notarization run only on a macOS runner. Start the release
workflow manually and turn on the `sign_macos` input. The signed job is skipped
on normal pushes and on branches without the secrets.

| Secret | Value |
| --- | --- |
| `MAC_CSC_LINK` | Base64 of your Developer ID Application `.p12` file |
| `MAC_CSC_KEY_PASSWORD` | Password for the `.p12` file |
| `APPLE_ID` | Apple ID email used for notarization |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for that Apple ID |
| `APPLE_TEAM_ID` | Apple Developer team ID |
| `MAC_IDENTITY` (optional) | Signing identity name, if automatic discovery fails |

The optional job runs on `macos-15`. It removes the `mac.identity: null` line
from `desktop/package.json`, enables the hardened runtime and notarization,
and builds both DMG and zip files for x64 and arm64. The normal Linux job still
cross-builds unsigned zips, so releases keep working when macOS runners are
busy or unavailable.

After the signed job succeeds, the unsigned macOS upload is skipped and the signed DMG and zip files are uploaded to the same release. The `SHA256SUMS.txt` job runs after that upload, so the checksum file covers the final files. If the signed build fails or is skipped, the normal unsigned zip upload still runs.

## Checksums

Every release gets a `SHA256SUMS.txt` file that lists every other release
asset, including blockmaps. Verify downloads from the folder that holds the
release files:

```bash
sha256sum -c SHA256SUMS.txt
```

On macOS use `shasum -a 256 -c SHA256SUMS.txt`.

## What is still blocked

- A paid Windows code-signing certificate.
- A paid Apple Developer account with a Developer ID certificate.
- A working GitHub-hosted macOS runner for the optional signed job.
