import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createHmac } from 'crypto';
import { WebhookHandler } from './webhook-handler.js';

describe('WebhookHandler', () => {
  let handler: WebhookHandler;
  const webhookSecret = 'test-secret';

  beforeEach(() => {
    handler = new WebhookHandler({ webhookSecret });
    
    // Mock console methods to avoid noise in tests
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const createSignature = (payload: string): string => {
    const signature = createHmac('sha256', webhookSecret)
      .update(payload, 'utf8')
      .digest('hex');
    return `sha256=${signature}`;
  };

  const createWorkflowFailurePayload = () => ({
    action: 'completed',
    workflow_run: {
      id: 123,
      name: 'CI',
      node_id: 'WR_123',
      head_branch: 'main',
      head_sha: 'abc123',
      path: '.github/workflows/ci.yml',
      display_title: 'Test workflow',
      run_number: 1,
      event: 'push',
      status: 'completed',
      conclusion: 'failure',
      workflow_id: 456,
      url: 'https://api.github.com/repos/test/repo/actions/runs/123',
      html_url: 'https://github.com/test/repo/actions/runs/123',
      created_at: '2025-01-01T00:00:00Z',
      updated_at: '2025-01-01T00:01:00Z',
      run_started_at: '2025-01-01T00:00:30Z'
    },
    repository: {
      id: 789,
      name: 'repo',
      full_name: 'test/repo',
      owner: {
        id: 1,
        login: 'test',
        avatar_url: 'https://github.com/test.png',
        html_url: 'https://github.com/test',
        type: 'User'
      },
      private: false,
      html_url: 'https://github.com/test/repo',
      clone_url: 'https://github.com/test/repo.git',
      default_branch: 'main'
    },
    sender: {
      id: 1,
      login: 'test',
      avatar_url: 'https://github.com/test.png',
      html_url: 'https://github.com/test',
      type: 'User'
    }
  });

  describe('health endpoint', () => {
    it('should return health status', async () => {
      const response = await request(handler.getApp())
        .get('/health')
        .expect(200);

      expect(response.body).toMatchObject({
        status: 'healthy'
      });
      expect(response.body.timestamp).toBeDefined();
    });
  });

  describe('webhook endpoint', () => {
    it('should reject request without signature', async () => {
      const payload = JSON.stringify(createWorkflowFailurePayload());

      await request(handler.getApp())
        .post('/webhook')
        .set('X-GitHub-Event', 'workflow_run')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(401);
    });

    it('should reject request without event header', async () => {
      const payload = JSON.stringify(createWorkflowFailurePayload());
      const signature = createSignature(payload);

      await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', signature)
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(400);
    });

    it('should reject request with invalid signature', async () => {
      const payload = JSON.stringify(createWorkflowFailurePayload());

      await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', 'sha256=invalid')
        .set('X-GitHub-Event', 'workflow_run')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(401);
    });

    it('should reject request with invalid JSON', async () => {
      const payload = '{ invalid json';
      const signature = createSignature(payload);

      await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', signature)
        .set('X-GitHub-Event', 'workflow_run')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(400);
    });

    it('should reject request with invalid payload structure', async () => {
      const payload = JSON.stringify({ invalid: 'structure' });
      const signature = createSignature(payload);

      await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', signature)
        .set('X-GitHub-Event', 'workflow_run')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(400);
    });

    it('should accept valid workflow_run failure webhook', async () => {
      const payload = JSON.stringify(createWorkflowFailurePayload());
      const signature = createSignature(payload);

      const response = await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', signature)
        .set('X-GitHub-Event', 'workflow_run')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(200);

      expect(response.body).toMatchObject({
        status: 'processed',
        deliveryId: 'test-delivery-123'
      });
    });

    it('should accept valid workflow_run success webhook but not process it', async () => {
      const payloadData = createWorkflowFailurePayload();
      payloadData.workflow_run.conclusion = 'success';
      
      const payload = JSON.stringify(payloadData);
      const signature = createSignature(payload);

      await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', signature)
        .set('X-GitHub-Event', 'workflow_run')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(200);
    });

    it('should ignore non-workflow_run events', async () => {
      const payload = JSON.stringify({
        action: 'opened',
        issue: {
          id: 1,
          number: 1,
          title: 'Test issue',
          body: 'Test body', 
          state: 'open',
          state_reason: null,
          url: 'https://api.github.com/repos/test/repo/issues/1',
          html_url: 'https://github.com/test/repo/issues/1',
          created_at: '2025-01-01T00:00:00Z',
          updated_at: '2025-01-01T00:00:00Z'
        },
        repository: createWorkflowFailurePayload().repository,
        sender: createWorkflowFailurePayload().sender
      });
      const signature = createSignature(payload);

      await request(handler.getApp())
        .post('/webhook')
        .set('X-Hub-Signature-256', signature)
        .set('X-GitHub-Event', 'issues')
        .set('X-GitHub-Delivery', 'test-delivery-123')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(200);
    });
  });

  describe('unknown routes', () => {
    it('should return 404 for unknown routes', async () => {
      await request(handler.getApp())
        .get('/unknown')
        .expect(404);
    });
  });
});