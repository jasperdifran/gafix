import { describe, it, expect } from 'vitest';
import { GitHubWebhookPayloadSchema, WorkflowRunWebhookSchema } from './webhook.js';

describe('GitHubWebhookPayloadSchema', () => {
  it('should validate workflow run webhook', () => {
    const event = {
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
    };
    
    expect(() => WorkflowRunWebhookSchema.parse(event)).not.toThrow();
    expect(() => GitHubWebhookPayloadSchema.parse(event)).not.toThrow();
  });
});