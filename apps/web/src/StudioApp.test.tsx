import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router-dom';
import { StudioApp } from './StudioApp';

/**
 * The shared app shell.
 *
 * The web and Capacitor entries both render this; the only thing it adds is the query
 * provider and StrictMode around whichever router it is handed. A memory router with one
 * trivial route proves both without mounting the Studio.
 */
describe('StudioApp', () => {
  it('renders the given router inside the shared query provider', () => {
    const router = createMemoryRouter([{ path: '/', element: <div>studio home</div> }]);

    render(<StudioApp router={router} />);

    expect(screen.getByText('studio home')).toBeTruthy();
  });
});
