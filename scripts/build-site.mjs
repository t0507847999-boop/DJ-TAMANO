import { mkdir, writeFile } from 'node:fs/promises';

// CRM pages and their assets are served by the Node function.
await mkdir('.crm-build', { recursive: true });
await writeFile('.crm-build/robots.txt', 'User-agent: *\nDisallow: /\n');
