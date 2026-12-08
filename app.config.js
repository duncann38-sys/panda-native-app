const fs = require('node:fs');
const path = require('node:path');

function resolveGoogleServicesFile({
  appRoot = __dirname,
  configuredFile = process.env.GOOGLE_SERVICES_JSON,
  isEasAndroidBuild = process.env.EAS_BUILD_PLATFORM === 'android',
} = {}) {
  const configuredPath = typeof configuredFile === 'string' ? configuredFile.trim() : '';
  if (configuredPath) {
    return path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(appRoot, configuredPath);
  }

  // Never let a checked-in/local file silently replace the EAS Preview file.
  if (isEasAndroidBuild) return null;

  const localFallback = path.join(appRoot, 'google-services.json');
  return fs.existsSync(localFallback) ? localFallback : null;
}

function validateGoogleServicesFile(filePath, expectedProjectId, expectedPackage) {
  let firebaseConfig;
  try {
    firebaseConfig = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    throw new Error('GOOGLE_SERVICES_JSON is not valid Firebase Android configuration.');
  }

  if (!expectedProjectId || firebaseConfig.project_info?.project_id !== expectedProjectId) {
    throw new Error('Android Firebase project does not match the Panda account project.');
  }

  const matchingAndroidApp = Array.isArray(firebaseConfig.client)
    ? firebaseConfig.client.find(
      (client) => client.client_info?.android_client_info?.package_name === expectedPackage,
    )
    : undefined;
  if (!matchingAndroidApp) {
    throw new Error('Android Firebase configuration is missing the Panda app registration.');
  }
  const hasAndroidApiKey = Array.isArray(matchingAndroidApp.api_key)
    && matchingAndroidApp.api_key.some(
      (entry) => typeof entry.current_key === 'string' && entry.current_key.trim().length > 0,
    );
  if (!hasAndroidApiKey) {
    throw new Error('Android Firebase configuration is missing the app API key.');
  }
}

const appConfig = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY;
  const isEasAndroidBuild = process.env.EAS_BUILD_PLATFORM === 'android';
  const googleServicesFile = resolveGoogleServicesFile({ isEasAndroidBuild });
  if (process.env.EAS_BUILD_PLATFORM === 'android' && !key) {
    throw new Error('Android Google Maps configuration is missing. Refusing to build a crashing Map tab.');
  }
  if (isEasAndroidBuild && !googleServicesFile) {
    throw new Error('Android Firebase configuration is missing. Set GOOGLE_SERVICES_JSON as an EAS file variable for this build environment.');
  }
  if (googleServicesFile && !fs.existsSync(googleServicesFile)) {
    throw new Error('GOOGLE_SERVICES_JSON must point to an existing google-services.json file; no local fallback is used for EAS Android builds.');
  }
  if (googleServicesFile) {
    validateGoogleServicesFile(
      googleServicesFile,
      config.extra?.firebaseProjectId,
      config.android?.package,
    );
  }
  const android = { ...(config.android || {}) };
  // Do not inherit a stale static app.json value when the EAS file variable is absent.
  delete android.googleServicesFile;
  return {
    ...config,
    plugins: [...(config.plugins || []), '@react-native-community/datetimepicker'],
    android: {
      ...android,
      ...(googleServicesFile && { googleServicesFile }),
      config: { ...config.android?.config, googleMaps: { apiKey: key } },
    },
  };
};

module.exports = appConfig;
module.exports.resolveGoogleServicesFile = resolveGoogleServicesFile;
