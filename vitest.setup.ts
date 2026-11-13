import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// React Testing Library only auto-cleans when Vitest globals are enabled.
// This project imports `describe`/`it` explicitly, so cleanup is wired by hand.
afterEach(() => {
  cleanup();
});
