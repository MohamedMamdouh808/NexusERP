import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as taxesClient from '../../services/taxes-client';
import type {
  CreateTaxRateInput,
  ToggleTaxRateInput,
  UpdateTaxRateInput,
} from '../../services/taxes-client';

export function useTaxRates(activeOnly = false, enabled = true) {
  return useQuery({
    queryKey: ['taxes', { activeOnly }],
    queryFn: async () => {
      const result = await taxesClient.listTaxRates(activeOnly);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data.items;
    },
    enabled,
  });
}

export function useCreateTaxRate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateTaxRateInput) => {
      const result = await taxesClient.createTaxRate(input);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['taxes'] });
    },
  });
}

export function useUpdateTaxRate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string; input: UpdateTaxRateInput }) => {
      const result = await taxesClient.updateTaxRate(id, input);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['taxes'] });
    },
  });
}

export function useToggleTaxRate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string; input: ToggleTaxRateInput }) => {
      const result = await taxesClient.toggleTaxRate(id, input);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['taxes'] });
    },
  });
}
