import { useState, useEffect, useRef } from 'react';
import apiClient from '../api/client';

export const useOnlineStatus = (pollMs = 10000) => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const timer = useRef(null);

  useEffect(() => {
    const check = async () => {
      try {
        await apiClient.get('/status', { timeout: 4000 });
        setIsOnline(true);
      } catch {
        setIsOnline(false);
      }
    };
    // React to the device losing/regaining its network right away instead of waiting for the next poll
    const goOffline = () => setIsOnline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', check);

    check();
    timer.current = setInterval(check, pollMs);
    return () => {
      clearInterval(timer.current);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', check);
    };
  }, [pollMs]);

  return isOnline;
};
