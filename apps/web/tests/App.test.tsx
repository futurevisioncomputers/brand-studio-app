import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../src/App';

describe('Brand Studio Graphical App', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('enforces exact 4 roles: brand_manager only proposes, poster sees manual queue', () => {
    render(<App />);
    expect(screen.getByText(/CLI Bridge: Offline/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Team & Roles/i })).toBeInTheDocument();

    // Switch to Brand Manager (Akruti + Shaurya only)
    const userSelect = screen.getByLabelText(/Switch active user role/i);
    fireEvent.change(userSelect, { target: { value: 'u-brand-mgr' } });

    expect(screen.queryByRole('button', { name: /Team & Roles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Social Accounts/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Poster Manual Queue/i })).not.toBeInTheDocument();

    const brandSelect = screen.getByLabelText(/Active brand/i) as HTMLSelectElement;
    const options = Array.from(brandSelect.options).map((o) => o.text);
    expect(options.some((t) => t.includes('Akruti Sarees'))).toBe(true);
    expect(options.some((t) => t.includes('NERDIT'))).toBe(false);

    // Brand Manager cannot approve posts in Calendar & Queue
    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));
    expect(screen.queryByRole('button', { name: /Approve/i })).not.toBeInTheDocument();

    // Switch to Poster role: sees Poster Manual Queue and can mark posted
    fireEvent.change(userSelect, { target: { value: 'u-poster' } });
    expect(screen.getByRole('button', { name: /Poster Manual Queue/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Propose Post/i })).not.toBeInTheDocument();
  });

  it('onboards a new brand and persists in localStorage', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Add Brand/i }));
    fireEvent.change(screen.getByPlaceholderText(/Vastra Heritage/i), { target: { value: 'Kala Silk House' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Brand/i }));

    expect(screen.getByRole('heading', { level: 1, name: /Kala Silk House/i })).toBeInTheDocument();
    expect(window.localStorage.getItem('brand-studio:local-state:v2')).toContain('Kala Silk House');
  });
});
