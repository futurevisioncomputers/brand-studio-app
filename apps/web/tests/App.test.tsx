import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../src/App';

describe('Brand Studio Graphical App', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('supports per-brand mixed roles (brand_manager on Akruti, poster on Shaurya) and blocks approval for brand_manager', () => {
    render(<App />);
    expect(screen.getByText(/CLI Bridge: Offline/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Team & Roles/i })).toBeInTheDocument();

    // Switch to Ritu (brand_manager on akruti-sarees, poster on shaurya-creation)
    const userSelect = screen.getByLabelText(/Switch active user role/i);
    fireEvent.change(userSelect, { target: { value: 'u-mixed' } });

    expect(screen.queryByRole('button', { name: /Team & Roles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Social Accounts/i })).not.toBeInTheDocument();

    const brandSelect = screen.getByLabelText(/Active brand/i) as HTMLSelectElement;
    const options = Array.from(brandSelect.options).map((o) => o.value);
    expect(options).toContain('akruti-sarees');
    expect(options).toContain('shaurya-creation');
    expect(options).not.toContain('nerdit');

    // On Akruti Sarees (brand_manager): Propose Post visible, Poster Manual Queue hidden
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });
    expect(screen.getByRole('button', { name: /Propose Post/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Poster Manual Queue/i })).not.toBeInTheDocument();

    // Brand Manager cannot approve in Calendar & Queue
    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));
    expect(screen.queryByRole('button', { name: /Approve/i })).not.toBeInTheDocument();

    // Switch to Shaurya Creation (poster): Poster Manual Queue visible, Propose Post hidden
    fireEvent.change(brandSelect, { target: { value: 'shaurya-creation' } });
    expect(screen.getByRole('button', { name: /Poster Manual Queue/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Propose Post/i })).not.toBeInTheDocument();
  });

  it('allows adding a user with empty brands and shows zero brands when switched', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Team & Roles/i }));
    fireEvent.change(screen.getByPlaceholderText(/Full Name/i), { target: { value: 'New Poster' } });
    fireEvent.change(screen.getByPlaceholderText(/Email Address/i), { target: { value: 'newposter@local' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Member/i }));

    const userSelect = screen.getByLabelText(/Switch active user role/i) as HTMLSelectElement;
    const newOpt = Array.from(userSelect.options).find((o) => o.text.includes('New Poster'))!;
    fireEvent.change(userSelect, { target: { value: newOpt.value } });

    expect(screen.getByRole('heading', { level: 1, name: /No Brands Assigned/i })).toBeInTheDocument();
  });

  it('onboards a new brand and persists in localStorage', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Add Brand/i }));
    fireEvent.change(screen.getByPlaceholderText(/Vastra Heritage/i), { target: { value: 'Kala Silk House' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Brand/i }));

    expect(screen.getByRole('heading', { level: 1, name: /Kala Silk House/i })).toBeInTheDocument();
    expect(window.localStorage.getItem('brand-studio:local-state:v3')).toContain('Kala Silk House');
  });
});
