'use client';

import { useEffect, useState, type ReactNode } from 'react';

/**
 * Recharts measures the DOM, so charts cannot be rendered during SSR.
 * This wrapper defers the chart until the component is mounted in the browser.
 */
export function ClientOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return <>{mounted ? children : fallback}</>;
}
