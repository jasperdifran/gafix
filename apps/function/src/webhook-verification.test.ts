import { describe, it, expect } from 'vitest';
import { createHmac } from 'crypto';
import { verifyGitHubWebhookSignature } from './webhook-verification.js';

describe('webhook verification', () => {
  const secret = 'test-webhook-secret';
  const payload = JSON.stringify({ test: 'payload' });

  it('should verify valid signature', () => {
    const expectedSignature = createHmac('sha256', secret)
      .update(payload, 'utf8')
      .digest('hex');
    const signature = `sha256=${expectedSignature}`;
    
    const result = verifyGitHubWebhookSignature(payload, signature, secret);
    
    expect(result).toBe(true);
  });

  it('should reject invalid signature', () => {
    const signature = 'sha256=invalid_signature';
    
    const result = verifyGitHubWebhookSignature(payload, signature, secret);
    
    expect(result).toBe(false);
  });

  it('should reject signature without sha256 prefix', () => {
    const signature = 'c9f4fdd0f5c32a9f8d7e3c0e3e7a8f1f8c8d9e2e3f4a5b6c7d8e9f0a1b2c3d4e5f6';
    
    const result = verifyGitHubWebhookSignature(payload, signature, secret);
    
    expect(result).toBe(false);
  });

  it('should reject empty signature', () => {
    const signature = '';
    
    const result = verifyGitHubWebhookSignature(payload, signature, secret);
    
    expect(result).toBe(false);
  });

  it('should handle different payload content', () => {
    const differentPayload = JSON.stringify({ different: 'content' });
    const signature = 'sha256=c9f4fdd0f5c32a9f8d7e3c0e3e7a8f1f8c8d9e2e3f4a5b6c7d8e9f0a1b2c3d4e5f6';
    
    const result = verifyGitHubWebhookSignature(differentPayload, signature, secret);
    
    expect(result).toBe(false);
  });
});