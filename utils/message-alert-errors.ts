const FIREBASE_INSTALLATION_FAILURE =
  /FIS_AUTH_ERROR|fetching the token failed|FirebaseInstallations|Firebase Installations|java\.util\.concurrent\.ExecutionException/i;

export function getMessageAlertFailureMessage(error: unknown, fallback: string): string {
  const message =
    typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message.trim()
      : '';
  if (FIREBASE_INSTALLATION_FAILURE.test(message)) {
    return 'Panda could not authenticate with Firebase to register Android message alerts. Please try again later; if it continues, the Android Firebase app setup needs to be corrected.';
  }
  return message || fallback;
}
