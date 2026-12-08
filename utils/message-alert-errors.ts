const FIREBASE_INSTALLATION_FAILURE =
  /FIS_AUTH_ERROR|fetching the token failed|FirebaseInstallations|Firebase Installations|java\.util\.concurrent\.ExecutionException/i;

export function getMessageAlertFailureMessage(error: unknown, fallback: string): string {
  const message =
    typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message.trim()
      : '';
  if (FIREBASE_INSTALLATION_FAILURE.test(message)) {
    return 'Firebase rejected this Android device token (FIS_AUTH_ERROR). Panda left the alert off. The Firebase Android configuration for com.panda.pandamobile in panda-partners must be corrected before a new build can register this phone.';
  }
  return message || fallback;
}
