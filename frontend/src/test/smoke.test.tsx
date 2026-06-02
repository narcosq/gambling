import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '@/App';

afterEach(cleanup);

describe('App smoke', () => {
  it('mounts the shell and shows onboarding on first load', () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <App />
      </QueryClientProvider>,
    );
    // Onboarding step 1 copy renders (age gate flow not yet completed).
    expect(screen.getByText('Provably fair, always')).toBeInTheDocument();
  });
});
