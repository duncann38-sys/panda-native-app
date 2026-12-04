import { useEffect } from 'react';
import { useRouter } from 'expo-router';

export default function BookingsRoute() {
  const router = useRouter();
  useEffect(() => {
    router.replace({
      pathname: '/(tabs)/panda-me',
      params: { showBookings: String(Date.now()) },
    });
  }, [router]);
  return null;
}
