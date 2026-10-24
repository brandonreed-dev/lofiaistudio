import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { LicenseFacts } from '@lofiaistudio/shared';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { createLicenseRouter } from './license.js';

/**
 * `GET /api/license` — the contract the License panel reads.
 *
 * The file reading lives in `services/licenseInfo.ts` and is tested there; here the route is
 * wired to fixed facts so the envelope and the failure path are what is under test. The
 * shape matters because the panel renders `null` as "not reported" rather than as a value,
 * so a route that invented a version would be a lie the UI could not detect.
 */

const FACTS: LicenseFacts = {
  spdx: 'MIT',
  name: 'lofiaistudio',
  version: '0.1.0',
  copyrightHolder: 'Brandon Reed & LoFi AI Studio Contributors',
  repositoryUrl: 'https://github.com/brandonreed-dev/lofiaistudio',
  homepageUrl: 'https://lofiaistudio.com',
  licensePath: '/repo/LICENSE',
  licenseText: 'MIT License\n',
};

function appWith(readFacts: () => LicenseFacts): Express {
  const app = express();
  app.use(express.json());
  app.use('/api/license', createLicenseRouter({ readFacts }));
  return app;
}

describe('GET /api/license', () => {
  it('returns the facts in the standard envelope', async () => {
    const res = await apiRequest(appWith(() => FACTS))
      .get('/api/license')
      .expect(200);

    expect(res.body).toEqual({ success: true, data: FACTS });
  });

  it('reports unreadable files as null rather than omitting the fields', async () => {
    const res = await apiRequest(
      appWith(() => ({ ...FACTS, version: null, licensePath: null, licenseText: null, copyrightHolder: null })),
    )
      .get('/api/license')
      .expect(200);

    expect(res.body.data).toMatchObject({
      spdx: 'MIT',
      version: null,
      licensePath: null,
      licenseText: null,
      copyrightHolder: null,
    });
  });

  it('reports a read failure instead of a blank licence', async () => {
    const readFacts = vi.fn(() => {
      throw new Error('disk exploded');
    });

    const res = await apiRequest(appWith(readFacts)).get('/api/license').expect(500);

    expect(res.body).toMatchObject({ success: false });
    expect(res.body.error).toContain('disk exploded');
  });
});
