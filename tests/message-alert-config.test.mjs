import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import appConfig from '../app.config.js';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = fs.readFileSync(new URL('../utils/message-alert-errors.ts', import.meta.url), 'utf8');
const profileSource = fs.readFileSync(new URL('../app/(tabs)/profile.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const helperModule = { exports: {} };
runInNewContext(compiled, { module: helperModule, exports: helperModule.exports });
const { getMessageAlertFailureMessage } = helperModule.exports;
const { resolveGoogleServicesFile } = appConfig;

const baseConfig = {
  android: {
    package: 'com.panda.pandamobile',
    googleServicesFile: './stale-google-services.json',
  },
  extra: { firebaseProjectId: 'panda-partners' },
};

function runWithFirebaseConfig(firebaseConfig) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-firebase-config-'));
  const filePath = path.join(directory, 'google-services.json');
  fs.writeFileSync(filePath, JSON.stringify(firebaseConfig));
  const previousFile = process.env.GOOGLE_SERVICES_JSON;
  const previousKey = process.env.GOOGLE_MAPS_ANDROID_KEY;
  const previousPlatform = process.env.EAS_BUILD_PLATFORM;
  process.env.GOOGLE_SERVICES_JSON = filePath;
  process.env.GOOGLE_MAPS_ANDROID_KEY = 'test-only-map-key';
  delete process.env.EAS_BUILD_PLATFORM;
  try {
    return appConfig({ config: baseConfig });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
    if (previousFile === undefined) delete process.env.GOOGLE_SERVICES_JSON;
    else process.env.GOOGLE_SERVICES_JSON = previousFile;
    if (previousKey === undefined) delete process.env.GOOGLE_MAPS_ANDROID_KEY;
    else process.env.GOOGLE_MAPS_ANDROID_KEY = previousKey;
    if (previousPlatform === undefined) delete process.env.EAS_BUILD_PLATFORM;
    else process.env.EAS_BUILD_PLATFORM = previousPlatform;
  }
}

function validFirebaseConfig() {
  return {
    project_info: { project_id: 'panda-partners' },
    client: [{
      client_info: {
        android_client_info: { package_name: 'com.panda.pandamobile' },
      },
      api_key: [{ current_key: 'test-only-firebase-key' }],
    }],
  };
}

test('Android Firebase build config requires the Panda account project and package', () => {
  const configured = runWithFirebaseConfig(validFirebaseConfig());
  assert.match(configured.android.googleServicesFile, /panda-firebase-config-/);
  assert.notEqual(configured.android.googleServicesFile, './stale-google-services.json');
  assert.throws(
    () => runWithFirebaseConfig({ ...validFirebaseConfig(), project_info: { project_id: 'wrong-project' } }),
    /does not match the Panda account project/,
  );
  assert.throws(
    () => runWithFirebaseConfig({
      ...validFirebaseConfig(),
      client: [{ client_info: { android_client_info: { package_name: 'wrong.package' } } }],
    }),
    /missing the Panda app registration/,
  );
  assert.throws(
    () => runWithFirebaseConfig({
      ...validFirebaseConfig(),
      client: [{ client_info: { android_client_info: { package_name: 'com.panda.pandamobile' } } }],
    }),
    /missing the app API key/,
  );
});

test('Firebase config resolution prefers the explicit file and keeps local fallback out of EAS builds', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-firebase-resolution-'));
  const localFile = path.join(directory, 'google-services.json');
  const explicitFile = path.join(directory, 'preview-google-services.json');
  fs.writeFileSync(localFile, '{}');
  fs.writeFileSync(explicitFile, '{}');
  try {
    assert.equal(
      resolveGoogleServicesFile({ appRoot: directory, configuredFile: explicitFile, isEasAndroidBuild: true }),
      explicitFile,
    );
    assert.equal(
      resolveGoogleServicesFile({ appRoot: directory, configuredFile: '', isEasAndroidBuild: false }),
      localFile,
    );
    assert.equal(
      resolveGoogleServicesFile({ appRoot: directory, configuredFile: '', isEasAndroidBuild: true }),
      null,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Preview APK builds use the EAS preview environment', () => {
  const easConfig = JSON.parse(fs.readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));
  assert.equal(easConfig.build.preview.environment, 'preview');
  assert.equal(easConfig.build.preview.android.buildType, 'apk');
});

test('Android EAS builds fail rather than use a stale static or local Firebase file', () => {
  const previousFile = process.env.GOOGLE_SERVICES_JSON;
  const previousMapsKey = process.env.GOOGLE_MAPS_ANDROID_KEY;
  const previousPlatform = process.env.EAS_BUILD_PLATFORM;
  delete process.env.GOOGLE_SERVICES_JSON;
  process.env.GOOGLE_MAPS_ANDROID_KEY = 'test-only-map-key';
  process.env.EAS_BUILD_PLATFORM = 'android';
  try {
    assert.throws(() => appConfig({ config: baseConfig }), /Set GOOGLE_SERVICES_JSON as an EAS file variable/);
  } finally {
    if (previousFile === undefined) delete process.env.GOOGLE_SERVICES_JSON;
    else process.env.GOOGLE_SERVICES_JSON = previousFile;
    if (previousMapsKey === undefined) delete process.env.GOOGLE_MAPS_ANDROID_KEY;
    else process.env.GOOGLE_MAPS_ANDROID_KEY = previousMapsKey;
    if (previousPlatform === undefined) delete process.env.EAS_BUILD_PLATFORM;
    else process.env.EAS_BUILD_PLATFORM = previousPlatform;
  }
});

test('Firebase Installations auth failures show a safe, actionable message', () => {
  const result = getMessageAlertFailureMessage(
    new Error('Fetching the token failed: java.util.concurrent.ExecutionException: java.io.IOException: FIS_AUTH_ERROR'),
    'fallback',
  );
  assert.match(result, /register a fresh token/);
  assert.match(result, /API key and Android app restrictions/);
  assert.doesNotMatch(result, /ExecutionException/);
  assert.doesNotMatch(result, /before a new build/);
});

test('message-alert errors preserve readable app messages and use a fallback for unknown errors', () => {
  assert.equal(getMessageAlertFailureMessage(new Error('Allow Panda notifications first.'), 'fallback'),
    'Allow Panda notifications first.');
  assert.equal(getMessageAlertFailureMessage({ code: 'unknown' }, 'fallback'), 'fallback');
});

test('message alerts fetch a device token before registration and never save an empty token', () => {
  const handlerStart = profileSource.indexOf('const handleMessagePushChange = async');
  const handlerEnd = profileSource.indexOf('\n  const handleSendMessageTest', handlerStart);
  const handler = profileSource.slice(handlerStart, handlerEnd);
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart);
  const tokenFetchIndex = handler.indexOf('Notifications.getDevicePushTokenAsync()');
  const tokenValidationIndex = handler.indexOf("typeof deviceToken.data !== 'string' || !deviceToken.data.trim()");
  const registrationIndex = handler.indexOf('fetch(PANDA_PRODUCTION_API');
  assert.ok(tokenFetchIndex >= 0 && tokenFetchIndex < tokenValidationIndex);
  assert.ok(tokenValidationIndex < registrationIndex);
  assert.match(handler, /setMessagePushEnabled\(data\.enabled === true\)/);
  assert.match(handler, /if \(enabled\) setMessagePushEnabled\(false\)/);
  assert.match(handler, /getMessageAlertFailureMessage\(failure,/);
  assert.match(handler, /\.\.\.\(fcmToken \? \{ fcmToken \} : \{\}\)/);
});
