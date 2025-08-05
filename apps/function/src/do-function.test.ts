import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the webhook verification module before importing
vi.mock('./webhook-verification.js', () => ({
  verifyGitHubWebhookSignature: vi.fn()
}));

import { main } from './do-function.js';
import { verifyGitHubWebhookSignature } from './webhook-verification.js';

const mockVerify = vi.mocked(verifyGitHubWebhookSignature);

// Mock environment variables
const originalEnv = process.env;
const mockEnv = {
  GITHUB_WEBHOOK_SECRET: 'test-webhook-secret',
  GITHUB_APP_ID: '123456',
  GITHUB_APP_PRIVATE_KEY: 'test-private-key',
  AI_PROVIDER: 'claude',
  AI_API_KEY: 'test-ai-key',
  NODE_ENV: 'test'
};

describe('DigitalOcean Function', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv, ...mockEnv };
    mockVerify.mockReturnValue(false); // Default to false signature verification
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('Health Check', () => {
    it('should return healthy status for GET /health', async () => {
      const event = {
        httpMethod: 'GET',
        path: '/health',
        headers: {},
        body: '',
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(200);
      expect(JSON.parse(response.body)).toMatchObject({
        status: 'healthy',
        version: '1.0.0',
        environment: 'test'
      });
    });
  });

  describe('Webhook Handling', () => {
    it('should return 401 for missing signature', async () => {
      const event = {
        httpMethod: 'POST',
        path: '/webhook',
        headers: {
          'x-github-event': 'workflow_run'
        },
        body: JSON.stringify({ test: 'payload' }),
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(401);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Unauthorized',
        message: 'Missing signature header'
      });
    });

    it('should return 400 for missing event header', async () => {
      const event = {
        httpMethod: 'POST',
        path: '/webhook',
        headers: {
          'x-hub-signature-256': 'sha256=valid-signature'
        },
        body: JSON.stringify({ test: 'payload' }),
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(400);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Bad Request',
        message: 'Missing event header'
      });
    });

    it('should return 401 for invalid signature', async () => {
      mockVerify.mockReturnValue(false);

      const event = {
        httpMethod: 'POST',
        path: '/webhook',
        headers: {
          'x-hub-signature-256': 'sha256=invalid-signature',
          'x-github-event': 'workflow_run'
        },
        body: JSON.stringify({ test: 'payload' }),
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(401);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Unauthorized',
        message: 'Invalid signature'
      });
      expect(mockVerify).toHaveBeenCalled();
    });

    it('should return 400 for invalid JSON payload', async () => {
      mockVerify.mockReturnValue(true);

      const event = {
        httpMethod: 'POST',
        path: '/webhook',
        headers: {
          'x-hub-signature-256': 'sha256=valid-signature',
          'x-github-event': 'workflow_run'
        },
        body: 'invalid-json',
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(400);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Bad Request',
        message: 'Invalid JSON payload'
      });
    });

    it('should return 400 for invalid payload structure', async () => {
      mockVerify.mockReturnValue(true);

      const event = {
        httpMethod: 'POST',
        path: '/webhook',
        headers: {
          'x-hub-signature-256': 'sha256=valid-signature',
          'x-github-event': 'workflow_run'
        },
        body: JSON.stringify({ invalid: 'structure' }),
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(400);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Bad Request',
        message: 'Invalid payload structure'
      });
    });
  });

  describe('Route Handling', () => {
    it('should return 404 for unknown routes', async () => {
      const event = {
        httpMethod: 'GET',
        path: '/unknown-route',
        headers: {},
        body: '',
        isBase64Encoded: false
      };

      const response = await main(event);

      expect(response.statusCode).toBe(404);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Not Found',
        message: 'The requested endpoint does not exist'
      });
    });
  });

  describe('Configuration Validation', () => {
    it('should return 500 for missing required config', async () => {
      // Set up environment without required variables
      const originalEnv = process.env;
      process.env = { NODE_ENV: 'test' };

      const event = {
        httpMethod: 'GET',
        path: '/health',
        headers: {},
        body: '',
        isBase64Encoded: false
      };

      const response = await main(event);
      
      expect(response.statusCode).toBe(500);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Internal Server Error',
        message: 'An unexpected error occurred'
      });
      
      // Restore original environment
      process.env = originalEnv;
    });
  });

  describe('Base64 Encoding Support', () => {
    it('should handle base64 encoded payloads', async () => {
      mockVerify.mockReturnValue(true);

      const payload = JSON.stringify({ invalid: 'structure' });
      const base64Payload = Buffer.from(payload).toString('base64');
      
      const event = {
        httpMethod: 'POST',
        path: '/webhook',
        headers: {
          'x-hub-signature-256': 'sha256=valid-signature',
          'x-github-event': 'workflow_run'
        },
        body: base64Payload,
        isBase64Encoded: true
      };

      const response = await main(event);

      // Should fail due to invalid payload structure, but JSON parsing should work
      expect(response.statusCode).toBe(400);
      expect(JSON.parse(response.body)).toMatchObject({
        error: 'Bad Request',
        message: 'Invalid payload structure'
      });
    });
  });
});