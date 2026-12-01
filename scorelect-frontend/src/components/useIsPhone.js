// src/components/useIsPhone.js
import { useEffect, useState } from 'react';

// Phone: narrow screen, or a touch device whose short side is phone-sized
export function isPhoneScreen() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) return true;
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return touch && shortSide <= 768;
}

export default function useIsPhone() {
  const [isPhone, setIsPhone] = useState(isPhoneScreen);
  useEffect(() => {
    const update = () => setIsPhone(isPhoneScreen());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return isPhone;
}