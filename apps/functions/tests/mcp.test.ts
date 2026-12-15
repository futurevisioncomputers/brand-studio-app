import { describe, expect, it } from 'vitest';
import type { BrandProfile } from '@brand-studio/shared';
import { BRAND_STUDIO_MCP_TOOLS, executeBrandMcpTool, handleBrandMcpRequest } from '../src/mcp';

describe('Brand Studio Cloud MCP server', () => {
  it('exposes discovery metadata and all 6 WhatsApp/Enquiry follow-up tools on GET', async () => {
    const res = await handleBrandMcpRequest({ method: 'GET' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      server: 'brand-studio-cloud-mcp',
      transport: 'streamable-http',
      isolation: 'strict-per-brand (brands/{brandId}/waChats)',
    });
    expect(BRAND_STUDIO_MCP_TOOLS.map((t) => t.name)).toContain('whatsapp_get_followup_report');
    expect(BRAND_STUDIO_MCP_TOOLS.map((t) => t.name)).toContain('whatsapp_update_followup');
  });

  it('rejects POST requests missing a valid Bearer token', async () => {
    const res = await handleBrandMcpRequest({
      method: 'POST',
      headers: {},
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(res.status).toBe(401);
  });

  it('blocks cross-brand tool calls strictly', async () => {
    const fvBrand = { id: 'futurevision', name: 'Future Vision' } as BrandProfile;
    await expect(
      executeBrandMcpTool(fvBrand, 'whatsapp_list_chats', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
  });
});
