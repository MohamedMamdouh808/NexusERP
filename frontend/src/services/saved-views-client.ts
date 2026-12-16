import { requestJson } from '../lib/api-client';

export interface SavedView {
  id: string;
  organizationId: string;
  userId: string;
  module: string;
  name: string;
  filters: unknown;
  sorting: unknown;
  createdAt: string;
  updatedAt: string;
}

export async function listSavedViews(module?: string) {
  const query = module ? `?module=${encodeURIComponent(module)}` : '';
  return requestJson<{ savedViews: SavedView[] }>(`/api/v1/saved-views${query}`);
}

export async function createSavedView(input: {
  module: string;
  name: string;
  filters?: unknown;
  sorting?: unknown;
}) {
  return requestJson<{ savedView: SavedView }>('/api/v1/saved-views', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateSavedView(
  id: string,
  input: { name?: string; filters?: unknown; sorting?: unknown },
) {
  return requestJson<{ savedView: SavedView }>(`/api/v1/saved-views/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteSavedView(id: string) {
  return requestJson(`/api/v1/saved-views/${id}`, { method: 'DELETE' });
}
