import { describe, it, expect } from 'vitest';
import { WebhookHandler, verifyGitHubWebhookSignature } from './index.js';

describe('index exports', () => {
  it('should export WebhookHandler', () => {
    expect(WebhookHandler).toBeDefined();
    expect(typeof WebhookHandler).toBe('function');
  });

  it('should export verifyGitHubWebhookSignature', () => {
    expect(verifyGitHubWebhookSignature).toBeDefined();
    expect(typeof verifyGitHubWebhookSignature).toBe('function');
  });
});