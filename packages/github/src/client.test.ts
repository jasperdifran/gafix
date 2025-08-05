import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GitHubClient, GitHubClientError } from './client';
import type { GitHubConfig } from '@gafix/core';

const mockOctokit = {
  request: vi.fn(),
  auth: vi.fn()
};

vi.mock('@octokit/core', () => ({
  Octokit: {
    plugin: vi.fn(() => vi.fn(() => mockOctokit))
  }
}));

vi.mock('@octokit/auth-app', () => ({
  createAppAuth: vi.fn()
}));

vi.mock('@octokit/plugin-throttling', () => ({
  throttling: {}
}));

vi.mock('@octokit/plugin-retry', () => ({
  retry: {}
}));

const mockConfig: GitHubConfig = {
  app_id: 123456,
  private_key: '-----BEGIN PRIVATE KEY-----\nMOCK_PRIVATE_KEY\n-----END PRIVATE KEY-----',
  webhook_secret: 'mock_webhook_secret',
  installation_id: 789
};

describe('GitHubClient', () => {
  let client: GitHubClient;

  beforeEach(() => {
    vi.clearAllMocks();
    client = new GitHubClient({ config: mockConfig });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should initialize with config', () => {
      expect(client).toBeInstanceOf(GitHubClient);
    });

    it('should use installationId from options over config', () => {
      const customInstallationId = 999;
      const clientWithCustomId = new GitHubClient({
        config: mockConfig,
        installationId: customInstallationId
      });
      expect(clientWithCustomId).toBeInstanceOf(GitHubClient);
    });
  });

  describe('getWorkflowRuns', () => {
    it('should fetch and parse workflow runs', async () => {
      const mockWorkflowRuns = {
        total_count: 1,
        workflow_runs: [{
          id: 123,
          name: 'Test Workflow',
          node_id: 'WF_kwDOABCDEF',
          head_branch: 'main',
          head_sha: 'abc123',
          path: '.github/workflows/test.yml',
          display_title: 'Test workflow run',
          run_number: 1,
          event: 'push',
          status: 'completed',
          conclusion: 'success',
          workflow_id: 456,
          url: 'https://api.github.com/repos/owner/repo/actions/runs/123',
          html_url: 'https://github.com/owner/repo/actions/runs/123',
          created_at: '2023-01-01T00:00:00Z',
          updated_at: '2023-01-01T00:01:00Z',
          run_started_at: '2023-01-01T00:00:00Z'
        }]
      };

      mockOctokit.request.mockResolvedValue({ data: mockWorkflowRuns });

      const result = await client.getWorkflowRuns('owner', 'repo');

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/runs', {
        owner: 'owner',
        repo: 'repo'
      });
      expect(result).toEqual(mockWorkflowRuns.workflow_runs);
    });

    it('should pass options to the API call', async () => {
      mockOctokit.request.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });

      await client.getWorkflowRuns('owner', 'repo', {
        status: 'completed',
        per_page: 10
      });

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/runs', {
        owner: 'owner',
        repo: 'repo',
        status: 'completed',
        per_page: 10
      });
    });

    it('should handle API errors', async () => {
      const apiError = new Error('API Error');
      (apiError as any).status = 404;
      mockOctokit.request.mockRejectedValue(apiError);

      await expect(client.getWorkflowRuns('owner', 'repo')).rejects.toThrow(GitHubClientError);
    });
  });

  describe('getWorkflowRun', () => {
    it('should fetch and parse a single workflow run', async () => {
      const mockWorkflowRun = {
        id: 123,
        name: 'Test Workflow',
        node_id: 'WF_kwDOABCDEF',
        head_branch: 'main',
        head_sha: 'abc123',
        path: '.github/workflows/test.yml',
        display_title: 'Test workflow run',
        run_number: 1,
        event: 'push',
        status: 'completed',
        conclusion: 'success',
        workflow_id: 456,
        url: 'https://api.github.com/repos/owner/repo/actions/runs/123',
        html_url: 'https://github.com/owner/repo/actions/runs/123',
        created_at: '2023-01-01T00:00:00Z',
        updated_at: '2023-01-01T00:01:00Z',
        run_started_at: '2023-01-01T00:00:00Z'
      };

      mockOctokit.request.mockResolvedValue({ data: mockWorkflowRun });

      const result = await client.getWorkflowRun('owner', 'repo', 123);

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/runs/{run_id}', {
        owner: 'owner',
        repo: 'repo',
        run_id: 123
      });
      expect(result).toEqual(mockWorkflowRun);
    });
  });

  describe('getWorkflowRunJobs', () => {
    it('should fetch and parse workflow run jobs', async () => {
      const mockJobs = {
        total_count: 1,
        jobs: [{
          url: 'https://api.github.com/repos/owner/repo/actions/jobs/123',
          html_url: 'https://github.com/owner/repo/runs/123',
          id: 123,
          node_id: 'J_kwDOABCDEF',
          name: 'test-job',
          status: 'completed',
          conclusion: 'success',
          started_at: '2023-01-01T00:00:00Z',
          completed_at: '2023-01-01T00:01:00Z',
          steps: [{
            name: 'Checkout',
            status: 'completed',
            conclusion: 'success',
            number: 1,
            started_at: '2023-01-01T00:00:00Z',
            completed_at: '2023-01-01T00:00:30Z'
          }]
        }]
      };

      mockOctokit.request.mockResolvedValue({ data: mockJobs });

      const result = await client.getWorkflowRunJobs('owner', 'repo', 123);

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs', {
        owner: 'owner',
        repo: 'repo',
        run_id: 123
      });
      expect(result).toEqual(mockJobs.jobs);
    });
  });

  describe('getWorkflowRunLogs', () => {
    it('should fetch workflow run logs as string', async () => {
      const mockLogs = 'Mock log content';
      mockOctokit.request.mockResolvedValue({ data: mockLogs });

      const result = await client.getWorkflowRunLogs('owner', 'repo', 123);

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/runs/{run_id}/logs', {
        owner: 'owner',
        repo: 'repo',
        run_id: 123,
        headers: {
          accept: 'application/vnd.github+json'
        }
      });
      expect(result).toBe(mockLogs);
    });

    it('should handle binary log data', async () => {
      const mockBuffer = new ArrayBuffer(8);
      const view = new Uint8Array(mockBuffer);
      view.set([72, 101, 108, 108, 111]); // "Hello"
      
      mockOctokit.request.mockResolvedValue({ data: mockBuffer });

      const result = await client.getWorkflowRunLogs('owner', 'repo', 123);

      expect(typeof result).toBe('string');
    });
  });

  describe('getRepository', () => {
    it('should fetch and parse repository information', async () => {
      const mockRepo = {
        id: 123,
        name: 'test-repo',
        full_name: 'owner/test-repo',
        owner: {
          id: 456,
          login: 'owner',
          avatar_url: 'https://github.com/owner.png',
          html_url: 'https://github.com/owner',
          type: 'User'
        },
        private: false,
        html_url: 'https://github.com/owner/test-repo',
        clone_url: 'https://github.com/owner/test-repo.git',
        default_branch: 'main'
      };

      mockOctokit.request.mockResolvedValue({ data: mockRepo });

      const result = await client.getRepository('owner', 'test-repo');

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}', {
        owner: 'owner',
        repo: 'test-repo'
      });
      expect(result).toEqual(mockRepo);
    });
  });

  describe('getFileContent', () => {
    it('should fetch and parse file content', async () => {
      const mockFile = {
        name: 'test.txt',
        path: 'test.txt',
        sha: 'abc123',
        size: 100,
        url: 'https://api.github.com/repos/owner/repo/contents/test.txt',
        html_url: 'https://github.com/owner/repo/blob/main/test.txt',
        git_url: 'https://api.github.com/repos/owner/repo/git/blobs/abc123',
        download_url: 'https://raw.githubusercontent.com/owner/repo/main/test.txt',
        type: 'file',
        content: 'VGVzdCBjb250ZW50',
        encoding: 'base64'
      };

      mockOctokit.request.mockResolvedValue({ data: mockFile });

      const result = await client.getFileContent('owner', 'repo', 'test.txt');

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/contents/{path}', {
        owner: 'owner',
        repo: 'repo',
        path: 'test.txt'
      });
      expect(result).toEqual(mockFile);
    });

    it('should include ref parameter when provided', async () => {
      const mockFile = {
        name: 'test.txt',
        path: 'test.txt',
        sha: 'abc123',
        size: 100,
        url: 'https://api.github.com/repos/owner/repo/contents/test.txt',
        html_url: 'https://github.com/owner/repo/blob/develop/test.txt',
        git_url: 'https://api.github.com/repos/owner/repo/git/blobs/abc123',
        download_url: 'https://raw.githubusercontent.com/owner/repo/develop/test.txt',
        type: 'file',
        content: 'VGVzdCBjb250ZW50',
        encoding: 'base64'
      };

      mockOctokit.request.mockResolvedValue({ data: mockFile });

      await client.getFileContent('owner', 'repo', 'test.txt', 'develop');

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/contents/{path}', {
        owner: 'owner',
        repo: 'repo',
        path: 'test.txt',
        ref: 'develop'
      });
    });
  });

  describe('updateFile', () => {
    it('should update file content', async () => {
      const mockResponse = {
        content: {
          name: 'test.txt',
          path: 'test.txt',
          sha: 'def456',
          size: 120,
          url: 'https://api.github.com/repos/owner/repo/contents/test.txt',
          html_url: 'https://github.com/owner/repo/blob/main/test.txt',
          git_url: 'https://api.github.com/repos/owner/repo/git/blobs/def456',
          download_url: 'https://raw.githubusercontent.com/owner/repo/main/test.txt',
          type: 'file'
        }
      };

      mockOctokit.request.mockResolvedValue({ data: mockResponse });

      const result = await client.updateFile('owner', 'repo', 'test.txt', {
        message: 'Update test file',
        content: 'Updated content',
        sha: 'abc123'
      });

      expect(mockOctokit.request).toHaveBeenCalledWith('PUT /repos/{owner}/{repo}/contents/{path}', {
        owner: 'owner',
        repo: 'repo',
        path: 'test.txt',
        message: 'Update test file',
        content: Buffer.from('Updated content').toString('base64'),
        sha: 'abc123'
      });
      expect(result).toEqual(mockResponse.content);
    });
  });

  describe('createBranch', () => {
    it('should create a new branch', async () => {
      const mockRef = {
        ref: 'refs/heads/feature-branch',
        object: {
          sha: 'abc123',
          url: 'https://api.github.com/repos/owner/repo/git/commits/abc123'
        }
      };

      mockOctokit.request.mockResolvedValue({ data: mockRef });

      const result = await client.createBranch('owner', 'repo', 'feature-branch', 'abc123');

      expect(mockOctokit.request).toHaveBeenCalledWith('POST /repos/{owner}/{repo}/git/refs', {
        owner: 'owner',
        repo: 'repo',
        ref: 'refs/heads/feature-branch',
        sha: 'abc123'
      });
      expect(result).toEqual({
        name: 'feature-branch',
        commit: {
          sha: 'abc123',
          url: 'https://api.github.com/repos/owner/repo/git/commits/abc123'
        },
        protected: false
      });
    });
  });

  describe('getBranch', () => {
    it('should fetch branch information', async () => {
      const mockBranch = {
        name: 'main',
        commit: {
          sha: 'abc123',
          url: 'https://api.github.com/repos/owner/repo/commits/abc123'
        },
        protected: true
      };

      mockOctokit.request.mockResolvedValue({ data: mockBranch });

      const result = await client.getBranch('owner', 'repo', 'main');

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/branches/{branch}', {
        owner: 'owner',
        repo: 'repo',
        branch: 'main'
      });
      expect(result).toEqual(mockBranch);
    });
  });

  describe('createPullRequest', () => {
    it('should create a pull request', async () => {
      const mockPR = {
        id: 123,
        number: 1,
        title: 'Test PR',
        body: 'Test PR body',
        state: 'open',
        draft: false,
        merged: false,
        mergeable: true,
        url: 'https://api.github.com/repos/owner/repo/pulls/1',
        html_url: 'https://github.com/owner/repo/pull/1',
        head: {
          ref: 'feature-branch',
          sha: 'abc123',
          repo: null
        },
        base: {
          ref: 'main',
          sha: 'def456',
          repo: {
            id: 789,
            name: 'repo',
            full_name: 'owner/repo',
            owner: {
              id: 456,
              login: 'owner',
              avatar_url: 'https://github.com/owner.png',
              html_url: 'https://github.com/owner',
              type: 'User'
            },
            private: false,
            html_url: 'https://github.com/owner/repo',
            clone_url: 'https://github.com/owner/repo.git',
            default_branch: 'main'
          }
        },
        created_at: '2023-01-01T00:00:00Z',
        updated_at: '2023-01-01T00:01:00Z'
      };

      mockOctokit.request.mockResolvedValue({ data: mockPR });

      const result = await client.createPullRequest('owner', 'repo', {
        title: 'Test PR',
        head: 'feature-branch',
        base: 'main',
        body: 'Test PR body'
      });

      expect(mockOctokit.request).toHaveBeenCalledWith('POST /repos/{owner}/{repo}/pulls', {
        owner: 'owner',
        repo: 'repo',
        title: 'Test PR',
        head: 'feature-branch',
        base: 'main',
        body: 'Test PR body',
        draft: false
      });
      expect(result).toEqual(mockPR);
    });
  });

  describe('getPullRequest', () => {
    it('should fetch pull request information', async () => {
      const mockPR = {
        id: 123,
        number: 1,
        title: 'Test PR',
        body: 'Test PR body',
        state: 'open',
        draft: false,
        merged: false,
        mergeable: true,
        url: 'https://api.github.com/repos/owner/repo/pulls/1',
        html_url: 'https://github.com/owner/repo/pull/1',
        head: {
          ref: 'feature-branch',
          sha: 'abc123',
          repo: null
        },
        base: {
          ref: 'main',
          sha: 'def456',
          repo: {
            id: 789,
            name: 'repo',
            full_name: 'owner/repo',
            owner: {
              id: 456,
              login: 'owner',
              avatar_url: 'https://github.com/owner.png',
              html_url: 'https://github.com/owner',
              type: 'User'
            },
            private: false,
            html_url: 'https://github.com/owner/repo',
            clone_url: 'https://github.com/owner/repo.git',
            default_branch: 'main'
          }
        },
        created_at: '2023-01-01T00:00:00Z',
        updated_at: '2023-01-01T00:01:00Z'
      };

      mockOctokit.request.mockResolvedValue({ data: mockPR });

      const result = await client.getPullRequest('owner', 'repo', 1);

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/pulls/{pull_number}', {
        owner: 'owner',
        repo: 'repo',
        pull_number: 1
      });
      expect(result).toEqual(mockPR);
    });
  });

  describe('updatePullRequest', () => {
    it('should update pull request', async () => {
      const mockPR = {
        id: 123,
        number: 1,
        title: 'Updated PR Title',
        body: 'Updated PR body',
        state: 'open',
        draft: false,
        merged: false,
        mergeable: true,
        url: 'https://api.github.com/repos/owner/repo/pulls/1',
        html_url: 'https://github.com/owner/repo/pull/1',
        head: {
          ref: 'feature-branch',
          sha: 'abc123',
          repo: null
        },
        base: {
          ref: 'main',
          sha: 'def456',
          repo: {
            id: 789,
            name: 'repo',
            full_name: 'owner/repo',
            owner: {
              id: 456,
              login: 'owner',
              avatar_url: 'https://github.com/owner.png',
              html_url: 'https://github.com/owner',
              type: 'User'
            },
            private: false,
            html_url: 'https://github.com/owner/repo',
            clone_url: 'https://github.com/owner/repo.git',
            default_branch: 'main'
          }
        },
        created_at: '2023-01-01T00:00:00Z',
        updated_at: '2023-01-01T00:01:00Z'
      };

      mockOctokit.request.mockResolvedValue({ data: mockPR });

      const result = await client.updatePullRequest('owner', 'repo', 1, {
        title: 'Updated PR Title',
        body: 'Updated PR body'
      });

      expect(mockOctokit.request).toHaveBeenCalledWith('PATCH /repos/{owner}/{repo}/pulls/{pull_number}', {
        owner: 'owner',
        repo: 'repo',
        pull_number: 1,
        title: 'Updated PR Title',
        body: 'Updated PR body'
      });
      expect(result).toEqual(mockPR);
    });
  });

  describe('getInstallationToken', () => {
    it('should get installation token', async () => {
      const mockToken = 'ghs_mock_installation_token';
      mockOctokit.auth.mockResolvedValue({ token: mockToken });

      const result = await client.getInstallationToken();

      expect(mockOctokit.auth).toHaveBeenCalledWith({ type: 'installation' });
      expect(result).toBe(mockToken);
    });
  });

  describe('validateInstallation', () => {
    it('should return true for valid installation', async () => {
      mockOctokit.request.mockResolvedValue({ data: {} });

      const result = await client.validateInstallation();

      expect(mockOctokit.request).toHaveBeenCalledWith('GET /installation', {});
      expect(result).toBe(true);
    });

    it('should return false for invalid installation', async () => {
      mockOctokit.request.mockRejectedValue(new Error('Invalid installation'));

      const result = await client.validateInstallation();

      expect(result).toBe(false);
    });
  });

  describe('error handling', () => {
    it('should handle 401 authentication errors', async () => {
      const authError = new Error('Bad credentials');
      (authError as any).status = 401;
      mockOctokit.request.mockRejectedValue(authError);

      await expect(client.getRepository('owner', 'repo')).rejects.toThrow(
        expect.objectContaining({
          message: 'GitHub authentication failed',
          code: 'GITHUB_API_ERROR',
          statusCode: 401
        })
      );
    });

    it('should handle 403 rate limit errors', async () => {
      const rateLimitError = new Error('API rate limit exceeded');
      (rateLimitError as any).status = 403;
      mockOctokit.request.mockRejectedValue(rateLimitError);

      await expect(client.getRepository('owner', 'repo')).rejects.toThrow(
        expect.objectContaining({
          message: 'GitHub API rate limit exceeded',
          code: 'API_RATE_LIMITED',
          statusCode: 403
        })
      );
    });

    it('should handle 404 not found errors', async () => {
      const notFoundError = new Error('Not Found');
      (notFoundError as any).status = 404;
      mockOctokit.request.mockRejectedValue(notFoundError);

      await expect(client.getRepository('owner', 'repo')).rejects.toThrow(
        expect.objectContaining({
          message: 'GitHub resource not found',
          code: 'GITHUB_API_ERROR',
          statusCode: 404
        })
      );
    });

    it('should handle generic errors', async () => {
      const genericError = new Error('Something went wrong');
      mockOctokit.request.mockRejectedValue(genericError);

      await expect(client.getRepository('owner', 'repo')).rejects.toThrow(
        expect.objectContaining({
          message: 'Something went wrong',
          code: 'GITHUB_API_ERROR'
        })
      );
    });
  });
});