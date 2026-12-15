# Android APK (Trusted Web Activity)

The APK is **not a second app**. It is a Trusted Web Activity generated with Google's Bubblewrap that
opens the deployed EXIT PWA full-screen in the phone's Chrome. Screens, themes, passkeys (Google Password
Manager), wallet state and the API are exactly the website's.

**Consequence:** the APK only works once the web app is deployed at its host (see
[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)). A phone cannot run the API or the local test chain itself.

## Prebuilt APK in this delivery

`release/EXIT_Android.apk`:

| Field | Value |
|---|---|
| Package | `com.exitproof.wallet` |
| Opens | `https://exit-proof-wallet.vercel.app/home?source=twa` |
| Signing | **Debug build**, signed with the build machine's Android debug key (APK Signature Scheme v2, verified with `apksigner`) |
| SDK | min 24 (Android 7.0), target 36 |

The signing certificate SHA-256 is recorded in `release/EXIT_Android.apk.json`.

Install it with *Settings → allow install from this source*, then open the downloaded file. Or use
`adb install release/EXIT_Android.apk`.

## Build your own (Windows)

```powershell
.\build-apk.bat --host your-app.vercel.app
```

What `scripts/build-apk.mjs` does:

1. Finds the Android SDK (`ANDROID_HOME`, or `%LOCALAPPDATA%\Android\Sdk` from Android Studio).
2. Finds JDK 17 or 21. If none is found, it downloads Eclipse Temurin 17 into `.tools/jdk17` and verifies
   the checksum from the Adoptium API. Android Studio's bundled JDK 25 is too new for Bubblewrap's
   Gradle 8.11.
3. Generates the TWA project with `@bubblewrap/core` into `apps/android-twa/build` (icons from
   `apps/web/public/icons`).
4. Runs `gradlew assembleDebug` (or `assembleRelease` with `--release`), copies the APK to
   `release/EXIT_Android.apk`, and prints its SHA-256 and the signing-certificate fingerprint.

Options: `--host`, `--package com.your.id`, `--version 1.0.1`, `--release`.

**Release signing:** with `--release`, Gradle needs your own keystore. Create it with `keytool` and wire it
into `apps/android-twa/build/app/build.gradle` as a signing config. Never commit keystores or passwords: they
are git-ignored and excluded from the ZIP.

## Full-screen (no URL bar): Digital Asset Links

Chrome shows the app without a URL bar only when the site proves it trusts the APK's signing key. Set
these on the Vercel web project, then redeploy:

```
ANDROID_PACKAGE_ID=com.exitproof.wallet
ANDROID_CERT_SHA256=<signingCertSha256 from release/EXIT_Android.apk.json>
```

`scripts/build-vercel.mjs` then serves `/.well-known/assetlinks.json`. Without it the app still works,
but shows a small Custom-Tab address bar.

## Not verified here

- No physical device or emulator run was performed; the APK was verified structurally
  (`apksigner verify`, `aapt2 dump badging`).
- TWA full-screen verification, passkeys inside the TWA, and deep links require the deployed host and a
  real phone.
