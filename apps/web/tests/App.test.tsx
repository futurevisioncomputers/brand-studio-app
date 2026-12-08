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

    const userSelect = screen.getByLabelText(/Switch active user role/i);
    fireEvent.change(userSelect, { target: { value: 'u-mixed' } });

    expect(screen.queryByRole('button', { name: /Team & Roles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Social Accounts/i })).not.toBeInTheDocument();

    const brandSelect = screen.getByLabelText(/Active brand/i) as HTMLSelectElement;
    const options = Array.from(brandSelect.options).map((o) => o.value);
    expect(options).toContain('akruti-sarees');
    expect(options).toContain('shaurya-creation');
    expect(options).not.toContain('nerdit');

    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });
    expect(screen.getByRole('button', { name: /Propose Post/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Poster Manual Queue/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));
    expect(screen.queryByRole('button', { name: /Approve/i })).not.toBeInTheDocument();

    fireEvent.change(brandSelect, { target: { value: 'shaurya-creation' } });
    expect(screen.getByRole('button', { name: /Poster Manual Queue/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Propose Post/i })).not.toBeInTheDocument();
  });

  it('supports Phase 2 ROI screens: Enquiry Inbox keyword detection, Link-in-Bio, and Festivals/Shopify', () => {
    render(<App />);
    const brandSelect = screen.getByLabelText(/Active brand/i);
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });

    fireEvent.click(screen.getByRole('button', { name: /Enquiry Inbox/i }));
    fireEvent.change(screen.getByPlaceholderText(/Customer Name/i), { target: { value: 'Kavita' } });
    fireEvent.change(screen.getByPlaceholderText(/Phone \/ WhatsApp/i), { target: { value: '+91 98250 11111' } });
    fireEvent.change(screen.getByPlaceholderText(/Enquiry message/i), { target: { value: 'Share wholesale bridal price' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Enquiry/i }));
    expect(screen.getByText(/Kavita/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Link-in-Bio & Links/i }));
    expect(screen.getByText(/Hosted Link-in-Bio Mini-Site/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Festivals & Catalog/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Draft from Product/i }));
    expect(screen.getByRole('heading', { name: /New Arrival: Royal Maroon Katan Silk Saree/i })).toBeInTheDocument();
  });

  it('onboards a new brand and persists in localStorage', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Add Brand/i }));
    fireEvent.change(screen.getByPlaceholderText(/Vastra Heritage/i), { target: { value: 'Kala Silk House' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Brand/i }));

    expect(screen.getByRole('heading', { level: 1, name: /Kala Silk House/i })).toBeInTheDocument();
    expect(window.localStorage.getItem('brand-studio:local-state:v5')).toContain('Kala Silk House');
  });
});
