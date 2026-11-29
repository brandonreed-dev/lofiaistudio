#!/usr/bin/env node
/**
 * Build a signed Android release bundle.
 *
 * The Gradle signing config is driven entirely by the environment, so no keystore or password
 * is stored in the repo. This script refuses to run without the four variables rather than
 * producing an unsigned AAB that looks like a release but cannot be uploaded:
 *
 *   LOFIAISTUDIO_ANDROID_KEYSTORE            absolute path to the .jks/.keystore
 *   LOFIAISTUDIO_ANDROID_KEYSTORE_PASSWORD
 *   LOFIAISTUDIO_ANDROID_KEY_ALIAS
 *   LOFIAISTUDIO_ANDROID_KEY_PASSWORD
 *
 * JDK 21 + Android SDK 36 are the same prerequisites as the debug build; see
 * `docs/context/mobile.md`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const required = [
  'LOFIAISTUDIO_ANDROID_KEYSTORE',
  'LOFIAISTUDIO_ANDROID_KEYSTORE_PASSWORD',
  'LOFIAISTUDIO_ANDROID_KEY_ALIAS',
  'LOFIAISTUDIO_ANDROID_KEY_PASSWORD',
];
const missing = required.filter((key) => !process.env[key]?.trim());
if (missing.length > 0) {
  console.error('A signed Android release needs a keystore. Missing:');
  for (const key of missing) console.error(`  - ${key}`);
  console.error('Generate one with `keytool` and set the variables; never commit the keystore.');
  process.exit(1);
}

const keystorePath = process.env.LOFIAISTUDIO_ANDROID_KEYSTORE.trim();
if (!existsSync(keystorePath)) {
  console.error(`LOFIAISTUDIO_ANDROID_KEYSTORE points at a file that does not exist: ${keystorePath}`);
  process.exit(1);
}

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const androidDir = join(repoRoot, 'apps', 'mobile', 'android');
const wrapper = join(androidDir, 'gradle', 'wrapper', 'gradle-wrapper.jar');

if (!existsSync(wrapper)) {
  console.error(`The Android project is missing its Gradle wrapper at ${wrapper}.`);
  process.exit(1);
}

const javaHome = process.env.JAVA_HOME;
const java = javaHome
  ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
  : process.platform === 'win32'
    ? 'java.exe'
    : 'java';

if (javaHome && !existsSync(java)) {
  console.error(`JAVA_HOME does not contain a Java executable: ${java}`);
  process.exit(1);
}
if (!javaHome) {
  console.warn('JAVA_HOME is not set; using `java` from PATH. Gradle 8.14 needs JDK 21 (JDK 25 is too new).');
}

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
if (!sdk && !existsSync(join(androidDir, 'local.properties'))) {
  console.warn('Neither ANDROID_HOME nor apps/mobile/android/local.properties is set; Gradle may not find the SDK.');
}

const result = spawnSync(
  java,
  [
    '-Dorg.gradle.appname=gradlew',
    '-classpath',
    'gradle/wrapper/gradle-wrapper.jar',
    'org.gradle.wrapper.GradleWrapperMain',
    'bundleRelease',
    '--no-daemon',
  ],
  {
    cwd: androidDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(sdk ? { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk } : {}),
    },
  },
);

if (result.error) {
  console.error(`Could not start Gradle: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

const aab = join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
if (!existsSync(aab)) {
  console.error(`The release build finished without producing ${aab}.`);
  process.exit(1);
}

console.log(`Signed Android App Bundle: ${aab} (${(statSync(aab).size / 1024 / 1024).toFixed(1)} MB)`);
