import type {
  ConvertCrmLeadInput,
  CreateCrmLeadInput,
  CrmConvertResultDto,
  CrmLeadDto,
  UpdateCrmLeadStageInput,
} from '@nexuserp/shared';
import { requestJson, type ApiResult } from '../lib/api-client';

export async function listCrmLeads(): Promise<ApiResult<{ readonly items: readonly CrmLeadDto[] }>> {
  return requestJson<{ readonly items: readonly CrmLeadDto[] }>('/api/v1/crm/leads');
}

export async function createCrmLead(input: CreateCrmLeadInput): Promise<ApiResult<CrmLeadDto>> {
  return requestJson<CrmLeadDto>('/api/v1/crm/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateCrmLeadStage(
  id: string,
  input: UpdateCrmLeadStageInput,
): Promise<ApiResult<CrmLeadDto>> {
  return requestJson<CrmLeadDto>(`/api/v1/crm/leads/${id}/stage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function convertCrmLead(
  id: string,
  input: ConvertCrmLeadInput,
): Promise<ApiResult<CrmConvertResultDto>> {
  return requestJson<CrmConvertResultDto>(`/api/v1/crm/leads/${id}/convert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
