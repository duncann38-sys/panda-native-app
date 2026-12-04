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

const baseConfig = {
  android: { package: 'com.panda.pandamobile' },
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
    }],
  };
}

test('Android Firebase build config requires the Panda account project and package', () => {
  assert.doesNotThrow(() => runWithFirebaseConfig(validFirebaseConfig()));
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
});

test('Firebase Installations auth failures show a safe, actionable message', () => {
  const result = getMessageAlertFailureMessage(
    new Error('Fetching the token failed: java.util.concurrent.ExecutionException: java.io.IOException: FIS_AUTH_ERROR'),
    'fallback',
  );
  assert.match(result, /Android message alerts/);
  assert.match(result, /Firebase app setup needs to be corrected/);
  assert.doesNotMatch(result, /FIS_AUTH_ERROR|ExecutionException/);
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
  assert.match(handler, /getMessageAlertFailureMessage\(failure,/);
  assert.match(handler, /\.\.\.\(fcmToken \? \{ fcmToken \} : \{\}\)/);
});
