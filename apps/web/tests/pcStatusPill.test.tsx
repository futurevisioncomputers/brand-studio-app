import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PcStatusPill from '../src/components/PcStatusPill';

describe('PC status pill in the header (owner 2026-12-14)', () => {
  it('shows the PC state with its details on hover', () => {
    const { rerender } = render(<PcStatusPill status={{ checked: true, online: true, seenAt: '2026-12-14T09:31:07.000Z', canvaConnected: true }} />);
    const pill = screen.getByRole('status');
    expect(pill).toHaveTextContent('PC online');
    expect(pill).toHaveAttribute('title', 'PC helper checked in 14 Dec 2026, 3:01 pm IST. Canva is signed in.');
    rerender(<PcStatusPill status={{ checked: true, online: false, seenAt: null, canvaConnected: false }} />);
    expect(screen.getByRole('status')).toHaveTextContent('PC offline');
  });
});
