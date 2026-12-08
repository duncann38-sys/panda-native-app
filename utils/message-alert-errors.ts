const FIREBASE_INSTALLATION_FAILURE =
  /FIS_AUTH_ERROR|fetching the token failed|FirebaseInstallations|Firebase Installations|java\.util\.concurrent\.ExecutionException/i;

export function getMessageAlertFailureMessage(error: unknown, fallback: string): string {
  const message =
    typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message.trim()
      : '';
  if (FIREBASE_INSTALLATION_FAILURE.test(message)) {
    return 'Firebase rejected this Android device token. Panda could not register a fresh token for this phone. Check the API key and Android app restrictions in the Firebase configuration packaged with this APK. After updating the EAS Preview file, build and install a new APK; if it still fails, clear Panda app data and try again.';
  }
  return message || fallback;
}
