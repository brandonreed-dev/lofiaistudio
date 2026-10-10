import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * Vitest runs without `globals: true`, so @testing-library/react cannot auto-
 * register its unmount-on-afterEach cleanup (it only does so when it detects a
 * global `afterEach`). Without this, the DOM from one `render()` leaks into
 * the next test in the same file and `getByText` starts matching duplicates.
 */
afterEach(() => {
  cleanup();
});
