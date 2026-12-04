import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { cookieFromResponse, createTestApp } from '../fixtures/app';

const samplesPerEndpoint = 5;
const routes = [
  { name: 'auth.me', path: '/api/v1/auth/me' },
  { name: 'contacts.list', path: '/api/v1/contacts?page=1&pageSize=25' },
  { name: 'products.list', path: '/api/v1/products?page=1&pageSize=25' },
  { name: 'inventory.balances', path: '/api/v1/inventory/stock-balances?page=1&pageSize=25' },
  { name: 'inventory.movements', path: '/api/v1/inventory/stock-movements?page=1&pageSize=25' },
  { name: 'purchasing.orders', path: '/api/v1/purchase-orders?page=1&pageSize=25' },
  { name: 'sales.orders', path: '/api/v1/sales-orders?page=1&pageSize=25' },
  { name: 'invoicing.invoices', path: '/api/v1/invoices?page=1&pageSize=25' },
  { name: 'invoicing.payments', path: '/api/v1/payments?page=1&pageSize=25' },
  { name: 'reports.stockOnHand', path: '/api/v1/reports/stock-on-hand?page=1&pageSize=25' },
  { name: 'reports.stockMovements', path: '/api/v1/reports/stock-movements?page=1&pageSize=25' },
  { name: 'reports.outstandingInvoices', path: '/api/v1/reports/outstanding-invoices?page=1&pageSize=25' },
  { name: 'reports.kpiSummary', path: '/api/v1/reports/kpi-summary' },
] as const;

function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] ?? 0;
}

describe('performance baseline on isolated generated dataset', () => {
  let app: INestApplication | undefined;

  beforeAll(async () => {
    const built = await createTestApp();
    app = built.app;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('records sequential latency, query count and payload size for core read endpoints', async () => {
    if (!app) throw new Error('Test application did not start');

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'perf.owner@nexusperf.test', password: 'Performance#019' })
      .expect(200);
    const cookie = cookieFromResponse(login);
    const results: Array<Record<string, number | string>> = [];

    for (const route of routes) {
      const durations: number[] = [];
      const queryCounts: number[] = [];
      let payloadBytes = 0;

      for (let sample = 0; sample < samplesPerEndpoint; sample += 1) {
        const startedAt = performance.now();
        const response = await request(app.getHttpServer())
          .get(route.path)
          .set('Cookie', cookie)
          .expect(200);
        durations.push(performance.now() - startedAt);
        const queryCount = Number(response.headers['x-query-count']);
        if (!Number.isFinite(queryCount)) {
          throw new Error(`Missing X-Query-Count instrumentation for ${route.name}`);
        }
        queryCounts.push(queryCount);
        payloadBytes = Buffer.byteLength(JSON.stringify(response.body));
      }

      const sorted = [...durations].sort((left, right) => left - right);
      results.push({
        endpoint: route.name,
        samples: samplesPerEndpoint,
        medianMs: Number(percentile(sorted, 0.5).toFixed(1)),
        p95Ms: Number(percentile(sorted, 0.95).toFixed(1)),
        queryCount: Math.max(...queryCounts),
        payloadBytes,
      });
    }

    console.log(`PERF_BASELINE ${JSON.stringify({ concurrency: 1, results })}`);
  }, 120_000);
});
