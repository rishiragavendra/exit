# android-twa

Packaging target only, not a second frontend. `scripts/build-apk.mjs` (or `windows\build-apk.bat`) generates
the Bubblewrap Trusted Web Activity project into `android-twa/build/` (git-ignored) and writes
`twa-manifest.json` here for reference. See [docs/ANDROID_BUILD.md](../docs/ANDROID_BUILD.md).
