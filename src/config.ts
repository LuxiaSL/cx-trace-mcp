import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const configSchema = z.object({
  TRACE_SERVER_URL: z.string().url().default('http://localhost:3847'),
  TRACE_SERVER_TOKEN: z.string().min(1, 'TRACE_SERVER_TOKEN is required'),
  REQUEST_TIMEOUT_MS: z
    .string()
    .transform((v) => parseInt(v, 10))
    .pipe(z.number().positive())
    .default('15000'),
});

export type Config = z.infer<typeof configSchema>;

let _config: Config | null = null;

export function loadConfig(): Config {
  if (_config) return _config;

  const result = configSchema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuration error:\n${issues}`);
  }

  _config = result.data;
  return _config;
}

export function getConfig(): Config {
  if (!_config) {
    throw new Error('Config not loaded. Call loadConfig() first.');
  }
  return _config;
}
