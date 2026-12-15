#!/usr/bin/env node
// windows\build-apk.bat -> Android APK as a Trusted Web Activity (TWA) for the DEPLOYED EXIT web app.
//
//   node scripts/build-apk.mjs --host exit-proof-wallet.vercel.app
//
// The APK is a thin native wrapper: it opens https://<host>/ full-screen in the user's Chrome, so the
// app, passkeys, wallet and both themes are exactly the deployed PWA (no second frontend).
// Output: release/EXIT_Android.apk (DEBUG-signed with the local Android debug key unless --release).
//
// Prerequisites: Android SDK (Android Studio). JDK 17 or 21 is found automatically, or a Temurin 17
// JDK is downloaded into .tools/jdk17 (checksum verified). Nothing is installed system-wide.
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { color, fail, isWin, log, root, sha256File, warn } from './lib/common.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const HOST = String(arg('--host', process.env.TWA_HOST ?? 'exit-proof-wallet.vercel.app')).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const PACKAGE_ID = arg('--package', process.env.ANDROID_PACKAGE_ID ?? 'com.exitproof.wallet');
const VERSION = arg('--version', '1.0.0');
const RELEASE = args.includes('--release');

function javaMajor(javaHome) {
  const bin = join(javaHome, 'bin', isWin ? 'java.exe' : 'java');
  if (!existsSync(bin)) return null;
  const r = spawnSync(bin, ['-version'], { encoding: 'utf8' });
  const m = /version "(\d+)/.exec(`${r.stderr}${r.stdout}`);
  return m ? Number(m[1]) : null;
}

async function ensureJdk() {
  const candidates = [process.env.JAVA_HOME, join(root, '.tools', 'jdk17'), 'C:\\Program Files\\Android\\Android Studio\\jbr'].filter(Boolean);
  for (const c of candidates) {
    let home = c;
    if (existsSync(c) && !existsSync(join(c, 'bin'))) {
      const sub = readdirSync(c).find((d) => existsSync(join(c, d, 'bin')));
      if (sub) home = join(c, sub);
    }
    const v = javaMajor(home);
    if (v === 17 || v === 21) return home;
    if (v) log(`skipping JDK ${v} at ${home} (Bubblewrap's Gradle 8.11 needs JDK 17 or 21)`);
  }
  const os = isWin ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  log(`downloading Eclipse Temurin JDK 17 (${os}/${arch}) into .tools/jdk17 ...`);
  const meta = await (await fetch(`https://api.adoptium.net/v3/assets/latest/17/hotspot?os=${os}&architecture=${arch}&image_type=jdk&vendor=eclipse`)).json();
  const pkg = meta?.[0]?.binary?.package;
  if (!pkg?.link || !pkg?.checksum) throw new Error('could not resolve a Temurin 17 download');
  const dir = join(root, '.tools', 'jdk17');
  mkdirSync(dir, { recursive: true });
  const archive = join(dir, pkg.name);
  const res = await fetch(pkg.link);
  if (!res.ok) throw new Error(`JDK download failed: HTTP ${res.status}`);
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
  if (sha256File(archive) !== pkg.checksum.toLowerCase()) {
    rmSync(archive, { force: true });
    throw new Error('JDK checksum mismatch; not using it');
  }
  log('JDK checksum verified');
  const r = isWin
    ? spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force -LiteralPath '${archive}' -DestinationPath '${dir}'`], { stdio: 'inherit' })
    : spawnSync('tar', ['-xzf', archive, '-C', dir], { stdio: 'inherit' });
  rmSync(archive, { force: true });
  if (r.status !== 0) throw new Error('could not unpack the JDK');
  const sub = readdirSync(dir).find((d) => existsSync(join(dir, d, 'bin')));
  if (!sub) throw new Error('JDK unpack produced no bin folder');
  return join(dir, sub);
}

function findSdk() {
  const c = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'AppData', 'Local', 'Android', 'Sdk'), join(homedir(), 'Library', 'Android', 'sdk'), join(homedir(), 'Android', 'Sdk')].filter(Boolean);
  return c.find((p) => existsSync(join(p, 'platforms'))) ?? null;
}

/** Bubblewrap downloads icons over HTTP; serve the repo's generated icons from a temporary local server. */
function serveIcons() {
  const dir = join(root, 'apps', 'web', 'public');
  const server = http.createServer((req, res) => {
    const p = join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(dir) || !existsSync(p) || statSync(p).isDirectory()) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('content-type', extname(p) === '.png' ? 'image/png' : 'application/octet-stream');
    createReadStream(p).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function debugCertSha256(javaHome) {
  const ks = join(homedir(), '.android', 'debug.keystore');
  if (!existsSync(ks)) return null;
  const keytool = join(javaHome, 'bin', isWin ? 'keytool.exe' : 'keytool');
  const r = spawnSync(keytool, ['-list', '-v', '-keystore', ks, '-alias', 'androiddebugkey', '-storepass', 'android'], { encoding: 'utf8' });
  const m = /SHA256:\s*([0-9A-F:]{95})/i.exec(r.stdout ?? '');
  return m ? m[1].toUpperCase() : null;
}

async function main() {
  const { TwaGenerator, TwaManifest, ConsoleLog } = await import('@bubblewrap/core');
  const sdk = findSdk();
  if (!sdk) throw new Error('Android SDK not found. Install Android Studio (SDK Manager) or set ANDROID_HOME.');
  const javaHome = await ensureJdk();
  log(`JDK: ${javaHome}`);
  log(`Android SDK: ${sdk}`);
  log(`TWA host: https://${HOST}  package: ${PACKAGE_ID}  ${RELEASE ? 'release' : 'debug'} build`);

  const projectDir = join(root, 'apps', 'android-twa', 'build');
  rmSync(projectDir, { recursive: true, force: true });
  mkdirSync(projectDir, { recursive: true });
  const server = await serveIcons();
  const port = server.address().port;
  try {
    const manifest = new TwaManifest({
      packageId: PACKAGE_ID,
      host: HOST,
      name: 'EXIT. Exit-Proof Wallet',
      launcherName: 'EXIT.',
      display: 'standalone',
      themeColor: '#080B0D',
      themeColorDark: '#080B0D',
      navigationColor: '#080B0D',
      navigationColorDark: '#080B0D',
      navigationDividerColor: '#080B0D',
      navigationDividerColorDark: '#080B0D',
      backgroundColor: '#080B0D',
      enableNotifications: false,
      startUrl: '/home?source=twa',
      iconUrl: `http://127.0.0.1:${port}/icons/icon-512.png`,
      maskableIconUrl: `http://127.0.0.1:${port}/icons/maskable-512.png`,
      splashScreenFadeOutDuration: 300,
      signingKey: { path: join(root, 'apps', 'android-twa', 'upload.keystore'), alias: 'exit' },
      appVersionName: VERSION,
      appVersion: VERSION,
      appVersionCode: 1,
      shortcuts: [],
      generatorApp: 'exit-build-apk',
      fallbackType: 'customtabs',
      features: {},
      alphaDependencies: { enabled: false },
      enableSiteSettingsShortcut: true,
      isChromeOSOnly: false,
      isMetaQuest: false,
      minSdkVersion: 24,
      orientation: 'portrait',
      fingerprints: [],
      additionalTrustedOrigins: [],
      retainedBundles: [],
    });
    const errors = manifest.validate?.();
    if (errors) throw new Error(`TWA manifest invalid: ${errors}`);
    await new TwaGenerator().createTwaProject(projectDir, manifest, new ConsoleLog('twa'));
    writeFileSync(join(root, 'apps', 'android-twa', 'twa-manifest.json'), JSON.stringify(manifest.toJson(), null, 2));
  } finally {
    server.close();
  }

  writeFileSync(join(projectDir, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\')}\n`);
  const gradlew = join(projectDir, isWin ? 'gradlew.bat' : 'gradlew');
  const task = RELEASE ? 'assembleRelease' : 'assembleDebug';
  log(`running Gradle ${task} (first run downloads Gradle and Android build tools)...`);
  const env = { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, PATH: `${join(javaHome, 'bin')}${isWin ? ';' : ':'}${process.env.PATH}` };
  const r = spawnSync(gradlew, [task, '--no-daemon', '--console=plain', '-q'], { cwd: projectDir, env, stdio: 'inherit', shell: isWin });
  if (r.status !== 0) throw new Error(`Gradle ${task} failed`);

  const apkDir = join(projectDir, 'app', 'build', 'outputs', 'apk', RELEASE ? 'release' : 'debug');
  const apk = readdirSync(apkDir).find((f) => f.endsWith('.apk'));
  if (!apk) throw new Error('Gradle finished but no APK was produced');
  mkdirSync(join(root, 'release'), { recursive: true });
  const outApk = join(root, 'release', 'EXIT_Android.apk');
  cpSync(join(apkDir, apk), outApk);
  const size = (statSync(outApk).size / 1024 / 1024).toFixed(2);
  const sha = sha256File(outApk);
  const cert = RELEASE ? null : debugCertSha256(javaHome);
  writeFileSync(
    join(root, 'release', 'EXIT_Android.apk.json'),
    JSON.stringify({ file: 'EXIT_Android.apk', build: RELEASE ? 'release' : 'debug (signed with the local Android debug key)', host: `https://${HOST}`, packageId: PACKAGE_ID, versionName: VERSION, sha256: sha, signingCertSha256: cert, builtAt: new Date().toISOString() }, null, 2),
  );
  console.log('');
  log(color.green(`APK ready: release/EXIT_Android.apk (${size} MB, ${RELEASE ? 'release' : 'DEBUG'} build)`));
  log(`SHA-256: ${sha}`);
  if (cert) {
    log(`Signing certificate SHA-256: ${cert}`);
    log(`For full-screen (no URL bar) set on Vercel: ANDROID_PACKAGE_ID=${PACKAGE_ID} ANDROID_CERT_SHA256=${cert} and redeploy.`);
  }
  warn(`The APK opens https://${HOST}. Deploy the web app there (or rebuild with --host <your-domain>).`);
}

main().catch((e) => {
  fail(e.message);
  process.exit(1);
});
