const fs = require('node:fs');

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

  const hasMatchingAndroidApp = Array.isArray(firebaseConfig.client)
    && firebaseConfig.client.some(
      (client) => client.client_info?.android_client_info?.package_name === expectedPackage,
    );
  if (!hasMatchingAndroidApp) {
    throw new Error('Android Firebase configuration is missing the Panda app registration.');
  }
}

module.exports = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (process.env.EAS_BUILD_PLATFORM === 'android' && !key) {
    throw new Error('Android Google Maps configuration is missing. Refusing to build a crashing Map tab.');
  }
  if (process.env.EAS_BUILD_PLATFORM === 'android' && !googleServicesFile) {
    throw new Error('Android Firebase configuration is missing. GOOGLE_SERVICES_JSON must be an EAS file environment variable.');
  }
  if (googleServicesFile && !fs.existsSync(googleServicesFile)) {
    throw new Error('GOOGLE_SERVICES_JSON must point to an existing google-services.json file.');
  }
  if (googleServicesFile) {
    validateGoogleServicesFile(
      googleServicesFile,
      config.extra?.firebaseProjectId,
      config.android?.package,
    );
  }
  return {
    ...config,
    plugins: [...(config.plugins || []), '@react-native-community/datetimepicker'],
    android: {
      ...config.android,
      ...(googleServicesFile && { googleServicesFile }),
      config: { ...config.android?.config, googleMaps: { apiKey: key } },
    },
  };
};
