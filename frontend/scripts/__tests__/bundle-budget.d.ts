declare module '*.mjs' {
  export interface BundleBudgetViolation {
    scope: string;
    actualKb: number;
    budgetKb: number;
    chunk?: string;
  }

  export function evaluateBundleBudgets(
    files: { name: string; bytes: number }[],
    budgets?: unknown,
  ): { files: { name: string; bytes: number }[]; totalBytes: number; violations: BundleBudgetViolation[] };
  export const BUNDLE_BUDGETS_KB: unknown;
  export function readBundleFiles(directory?: string): { name: string; bytes: number }[];
}
