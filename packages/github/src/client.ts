import { Octokit } from '@octokit/core';
import { createAppAuth } from '@octokit/auth-app';
import { throttling } from '@octokit/plugin-throttling';
import { retry } from '@octokit/plugin-retry';
import { z } from 'zod';
import {
  GitHubConfig,
  WorkflowRun,
  WorkflowRunSchema,
  GitHubRepository,
  GitHubRepositorySchema,
  PullRequest,
  PullRequestSchema,
  ErrorCode
} from '@gafix/core';

const MyOctokit = Octokit.plugin(throttling, retry);

const WorkflowRunsResponseSchema = z.object({
  total_count: z.number(),
  workflow_runs: z.array(WorkflowRunSchema)
});

const WorkflowJobLogSchema = z.object({
  url: z.string().url(),
  html_url: z.string().url(),
  id: z.number(),
  node_id: z.string(),
  name: z.string(),
  status: z.enum(['requested', 'in_progress', 'completed', 'queued', 'waiting']),
  conclusion: z.enum(['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required']).nullable(),
  started_at: z.string().datetime().nullable(),
  completed_at: z.string().datetime().nullable(),
  steps: z.array(z.object({
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
    number: z.number(),
    started_at: z.string().datetime().nullable(),
    completed_at: z.string().datetime().nullable()
  }))
});

const FileContentSchema = z.object({
  name: z.string(),
  path: z.string(),
  sha: z.string(),
  size: z.number(),
  url: z.string().url(),
  html_url: z.string().url(),
  git_url: z.string().url(),
  download_url: z.string().url().nullable(),
  type: z.enum(['file', 'dir']),
  content: z.string().optional(),
  encoding: z.string().optional()
});

const BranchSchema = z.object({
  name: z.string(),
  commit: z.object({
    sha: z.string(),
    url: z.string().url()
  }),
  protected: z.boolean()
});

export class GitHubClientError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly statusCode?: number,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'GitHubClientError';
  }
}

export interface GitHubClientOptions {
  config: GitHubConfig;
  installationId?: number;
}

export interface WorkflowRunsOptions {
  status?: 'completed' | 'action_required' | 'cancelled' | 'failure' | 'neutral' | 'skipped' | 'stale' | 'success' | 'timed_out' | 'in_progress' | 'queued' | 'requested' | 'waiting';
  conclusion?: 'success' | 'failure' | 'neutral' | 'cancelled' | 'skipped' | 'timed_out' | 'action_required';
  per_page?: number;
  page?: number;
}

export interface CreatePullRequestOptions {
  title: string;
  head: string;
  base: string;
  body?: string;
  draft?: boolean;
}

export interface UpdateFileOptions {
  message: string;
  content: string;
  sha?: string;
  branch?: string;
}

export type WorkflowJobLog = z.infer<typeof WorkflowJobLogSchema>;
export type FileContent = z.infer<typeof FileContentSchema>;
export type Branch = z.infer<typeof BranchSchema>;

export class GitHubClient {
  private octokit: InstanceType<typeof MyOctokit>;
  private installationId: number;

  constructor(options: GitHubClientOptions) {
    const { config, installationId } = options;

    const resolvedInstallationId = installationId ?? config.installation_id;
    if (resolvedInstallationId === undefined) {
      throw new GitHubClientError(
        'Installation ID is required. Provide it either in config or options.',
        'CONFIG_VALIDATION_ERROR'
      );
    }
    
    this.installationId = resolvedInstallationId;

    this.octokit = new MyOctokit({
      authStrategy: createAppAuth,
      auth: {
        appId: config.app_id,
        privateKey: config.private_key,
        installationId: this.installationId
      },
      throttle: {
        onRateLimit: (retryAfter: number, options: any) => {
          console.warn(
            `Request quota exhausted for request ${options.method} ${options.url}. Retrying after ${retryAfter} seconds.`
          );
          return true;
        },
        onSecondaryRateLimit: (retryAfter: number, options: any) => {
          console.warn(
            `Secondary rate limit detected for request ${options.method} ${options.url}. Retrying after ${retryAfter} seconds.`
          );
          return true;
        }
      },
      retry: {
        doNotRetry: ['400', '401', '403', '404', '422']
      }
    });
  }

  async getWorkflowRuns(
    owner: string,
    repo: string,
    options: WorkflowRunsOptions = {}
  ): Promise<WorkflowRun[]> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/actions/runs', {
        owner,
        repo,
        ...options
      });

      const parsed = WorkflowRunsResponseSchema.parse(response.data);
      return parsed.workflow_runs;
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getWorkflowRun(
    owner: string,
    repo: string,
    runId: number
  ): Promise<WorkflowRun> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}', {
        owner,
        repo,
        run_id: runId
      });

      return WorkflowRunSchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getWorkflowRunJobs(
    owner: string,
    repo: string,
    runId: number
  ): Promise<WorkflowJobLog[]> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs', {
        owner,
        repo,
        run_id: runId
      });

      const JobsResponseSchema = z.object({
        total_count: z.number(),
        jobs: z.array(WorkflowJobLogSchema)
      });

      const parsed = JobsResponseSchema.parse(response.data);
      return parsed.jobs;
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getWorkflowRunLogs(
    owner: string,
    repo: string,
    runId: number
  ): Promise<string> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}/logs', {
        owner,
        repo,
        run_id: runId,
        headers: {
          accept: 'application/vnd.github+json'
        }
      });

      if (typeof response.data === 'string') {
        return response.data;
      }

      return Buffer.from(response.data as ArrayBuffer).toString('utf-8');
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getRepository(owner: string, repo: string): Promise<GitHubRepository> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}', {
        owner,
        repo
      });

      return GitHubRepositorySchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getFileContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string
  ): Promise<FileContent> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
        owner,
        repo,
        path,
        ...(ref && { ref })
      });

      return FileContentSchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async updateFile(
    owner: string,
    repo: string,
    path: string,
    options: UpdateFileOptions
  ): Promise<FileContent> {
    try {
      const response = await this.octokit.request('PUT /repos/{owner}/{repo}/contents/{path}', {
        owner,
        repo,
        path,
        message: options.message,
        content: Buffer.from(options.content).toString('base64'),
        ...(options.sha && { sha: options.sha }),
        ...(options.branch && { branch: options.branch })
      });

      return FileContentSchema.parse(response.data.content);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async createBranch(
    owner: string,
    repo: string,
    branchName: string,
    fromSha: string
  ): Promise<Branch> {
    try {
      const response = await this.octokit.request('POST /repos/{owner}/{repo}/git/refs', {
        owner,
        repo,
        ref: `refs/heads/${branchName}`,
        sha: fromSha
      });

      const RefSchema = z.object({
        ref: z.string(),
        object: z.object({
          sha: z.string(),
          url: z.string().url()
        })
      });

      const refData = RefSchema.parse(response.data);
      
      return {
        name: branchName,
        commit: {
          sha: refData.object.sha,
          url: refData.object.url
        },
        protected: false
      };
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getBranch(
    owner: string,
    repo: string,
    branchName: string
  ): Promise<Branch> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/branches/{branch}', {
        owner,
        repo,
        branch: branchName
      });

      return BranchSchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async createPullRequest(
    owner: string,
    repo: string,
    options: CreatePullRequestOptions
  ): Promise<PullRequest> {
    try {
      const requestBody: any = {
        owner,
        repo,
        title: options.title,
        head: options.head,
        base: options.base,
        draft: options.draft ?? false
      };

      if (options.body) {
        requestBody.body = options.body;
      }

      const response = await this.octokit.request('POST /repos/{owner}/{repo}/pulls', requestBody);

      return PullRequestSchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getPullRequest(
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<PullRequest> {
    try {
      const response = await this.octokit.request('GET /repos/{owner}/{repo}/pulls/{pull_number}', {
        owner,
        repo,
        pull_number: pullNumber
      });

      return PullRequestSchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async updatePullRequest(
    owner: string,
    repo: string,
    pullNumber: number,
    options: Partial<CreatePullRequestOptions>
  ): Promise<PullRequest> {
    try {
      const response = await this.octokit.request('PATCH /repos/{owner}/{repo}/pulls/{pull_number}', {
        owner,
        repo,
        pull_number: pullNumber,
        ...(options.title && { title: options.title }),
        ...(options.body && { body: options.body }),
        ...(options.base && { base: options.base }),
        ...(options.draft !== undefined && { draft: options.draft })
      });

      return PullRequestSchema.parse(response.data);
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async getInstallationToken(): Promise<string> {
    try {
      const auth = await this.octokit.auth({ type: 'installation' }) as { token: string };
      return auth.token;
    } catch (error) {
      throw this.handleError(error, 'GITHUB_API_ERROR');
    }
  }

  async validateInstallation(): Promise<boolean> {
    try {
      await this.octokit.request('GET /installation', {});
      return true;
    } catch (error) {
      return false;
    }
  }

  private handleError(error: unknown, defaultCode: ErrorCode): GitHubClientError {
    if (error instanceof GitHubClientError) {
      return error;
    }

    if (error && typeof error === 'object' && 'status' in error) {
      const status = (error as any).status;
      const message = (error as any).message || 'GitHub API error';
      
      if (status === 401) {
        return new GitHubClientError('GitHub authentication failed', 'GITHUB_API_ERROR', status, error);
      }
      
      if (status === 403) {
        return new GitHubClientError('GitHub API rate limit exceeded', 'API_RATE_LIMITED', status, error);
      }
      
      if (status === 404) {
        return new GitHubClientError('GitHub resource not found', 'GITHUB_API_ERROR', status, error);
      }
      
      return new GitHubClientError(message, defaultCode, status, error);
    }

    return new GitHubClientError(
      error instanceof Error ? error.message : 'Unknown GitHub API error',
      defaultCode,
      undefined,
      error
    );
  }
}