#!/usr/bin/env node

import { build } from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import console from 'node:console';
import process from 'node:process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function bundleFunction() {
  try {
    console.log('🚀 Building standalone GAFIX webhook handler...');
    
    await build({
      entryPoints: [join(__dirname, 'src/do-function.ts')],
      bundle: true,
      platform: 'node',
      target: 'node18',
      outfile: join(__dirname, 'packages/gafix/webhook-handler/webhook-handler.js'),
      format: 'esm',
      external: [],
      minify: true,
      sourcemap: false,
      define: {
        'process.env.NODE_ENV': '"production"'
      },
      treeShaking: true,
      logLevel: 'info'
    });

    console.log('✅ Bundle created successfully at packages/gafix/webhook-handler/webhook-handler.js');
  } catch (error) {
    console.error('❌ Bundle failed:', error);
    process.exit(1);
  }
}

bundleFunction();