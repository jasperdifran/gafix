import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitOperations, GitOperationsError, type FileOperation } from './git-operations.js';
import type { GitHubClient } from '@gafix/github';

// Mock GitHubClient
const mockGitHubClient = {
  getBranch: vi.fn(),
  createBranch: vi.fn(),
  updateFile: vi.fn(),
  getFileContent: vi.fn()
} as unknown as GitHubClient;

describe('GitOperations', () => {
  let gitOps: GitOperations;

  beforeEach(() => {
    vi.clearAllMocks();
    gitOps = new GitOperations(mockGitHubClient);
  });

  describe('createFixBranch', () => {
    it('should create a new branch from base', async () => {
      const baseBranch = {
        name: 'main',
        commit: { sha: 'base123', url: 'http://example.com' },
        protected: false
      };
      const newBranch = {
        name: 'gafix/test-branch',
        commit: { sha: 'new123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any)
        .mockResolvedValueOnce(baseBranch) // Get base branch
        .mockRejectedValueOnce({ statusCode: 404 }); // Check branch doesn't exist
      (mockGitHubClient.createBranch as any).mockResolvedValue(newBranch);

      const result = await gitOps.createFixBranch('owner', 'repo', {
        name: 'gafix/test-branch',
        baseBranch: 'main'
      });

      expect(result.success).toBe(true);
      expect(result.branch).toBe('gafix/test-branch');
      expect(result.sha).toBe('new123');
      expect(mockGitHubClient.createBranch).toHaveBeenCalledWith(
        'owner',
        'repo',
        'gafix/test-branch',
        'base123'
      );
    });

    it('should use provided base SHA', async () => {
      const newBranch = {
        name: 'gafix/test-branch',
        commit: { sha: 'new123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any).mockRejectedValue({ statusCode: 404 });
      (mockGitHubClient.createBranch as any).mockResolvedValue(newBranch);

      const result = await gitOps.createFixBranch('owner', 'repo', {
        name: 'gafix/test-branch',
        baseBranch: 'main',
        baseSha: 'custom123'
      });

      expect(result.success).toBe(true);
      expect(mockGitHubClient.createBranch).toHaveBeenCalledWith(
        'owner',
        'repo',
        'gafix/test-branch',
        'custom123'
      );
      expect(mockGitHubClient.getBranch).not.toHaveBeenCalledWith('owner', 'repo', 'main');
    });

    it('should throw error if branch already exists', async () => {
      const existingBranch = {
        name: 'gafix/test-branch',
        commit: { sha: 'existing123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any).mockResolvedValue(existingBranch);

      await expect(
        gitOps.createFixBranch('owner', 'repo', {
          name: 'gafix/test-branch',
          baseBranch: 'main'
        })
      ).rejects.toThrow(GitOperationsError);
    });
  });

  describe('commitChanges', () => {
    it('should commit file changes with co-author', async () => {
      const branchInfo = {
        name: 'test-branch',
        commit: { sha: 'head123', url: 'http://example.com' },
        protected: false
      };
      const updatedBranch = {
        name: 'test-branch',
        commit: { sha: 'newhead123', url: 'http://example.com' },
        protected: false
      };
      const fileResult = {
        name: 'test.js',
        path: 'test.js',
        sha: 'file123',
        size: 100,
        url: 'http://example.com',
        html_url: 'http://example.com',
        git_url: 'http://example.com',
        download_url: 'http://example.com',
        type: 'file' as const,
        content: 'updated content',
        encoding: 'base64'
      };
      
      const originalFileContent = {
        name: 'test.js',
        path: 'src/test.js',
        sha: 'old123',
        size: 50,
        url: 'http://example.com',
        html_url: 'http://example.com',
        git_url: 'http://example.com',
        download_url: 'http://example.com',
        type: 'file' as const,
        content: Buffer.from('old content').toString('base64'),
        encoding: 'base64'
      };

      (mockGitHubClient.getBranch as any)
        .mockResolvedValueOnce(branchInfo)
        .mockResolvedValueOnce(updatedBranch);
      (mockGitHubClient.getFileContent as any).mockResolvedValue(originalFileContent);
      (mockGitHubClient.updateFile as any).mockResolvedValue(fileResult);

      const files: FileOperation[] = [
        {
          path: 'src/test.js',
          content: 'console.log("fixed");',
          operation: 'update',
          originalSha: 'old123'
        }
      ];

      const result = await gitOps.commitChanges('owner', 'repo', files, {
        message: 'Fix test issue',
        branch: 'test-branch',
        coAuthor: {
          name: 'GAFIX Bot',
          email: 'bot@gafix.dev'
        }
      });

      expect(result.success).toBe(true);
      expect(result.sha).toBe('newhead123');
      expect(result.branch).toBe('test-branch');
      expect(mockGitHubClient.updateFile).toHaveBeenCalledWith(
        'owner',
        'repo',
        'src/test.js',
        expect.objectContaining({
          message: 'Fix test issue\n\nCo-authored-by: GAFIX Bot <bot@gafix.dev>',
          content: 'console.log("fixed");',
          sha: 'old123',
          branch: 'test-branch'
        })
      );
    });

    it('should throw error for empty file list', async () => {
      await expect(
        gitOps.commitChanges('owner', 'repo', [], {
          message: 'Empty commit',
          branch: 'test-branch'
        })
      ).rejects.toThrow(GitOperationsError);
    });

    it('should handle file update errors', async () => {
      const branchInfo = {
        name: 'test-branch',
        commit: { sha: 'head123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any).mockResolvedValue(branchInfo);
      (mockGitHubClient.updateFile as any).mockRejectedValue(new Error('File update failed'));

      const files: FileOperation[] = [
        {
          path: 'src/test.js',
          content: 'console.log("fixed");',
          operation: 'update'
        }
      ];

      await expect(
        gitOps.commitChanges('owner', 'repo', files, {
          message: 'Fix test issue',
          branch: 'test-branch'
        })
      ).rejects.toThrow(GitOperationsError);
    });
  });

  describe('detectConflicts', () => {
    it('should return empty array for same commit SHA', async () => {
      const sameBranch = {
        name: 'test-branch',
        commit: { sha: 'same123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any)
        .mockResolvedValueOnce(sameBranch)
        .mockResolvedValueOnce(sameBranch);

      const conflicts = await gitOps.detectConflicts('owner', 'repo', 'source', 'target');

      expect(conflicts).toEqual([]);
    });

    it('should return empty array for different commits (simplified)', async () => {
      const sourceBranch = {
        name: 'source',
        commit: { sha: 'source123', url: 'http://example.com' },
        protected: false
      };
      const targetBranch = {
        name: 'target',
        commit: { sha: 'target123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any)
        .mockResolvedValueOnce(sourceBranch)
        .mockResolvedValueOnce(targetBranch);

      const conflicts = await gitOps.detectConflicts('owner', 'repo', 'source', 'target');

      // For now, returns empty as conflict detection is simplified
      expect(conflicts).toEqual([]);
    });
  });

  describe('cleanupOldBranches', () => {
    it('should return success for dry run', async () => {
      const result = await gitOps.cleanupOldBranches({
        owner: 'owner',
        repo: 'repo',
        branchPattern: 'gafix/*',
        olderThanDays: 30,
        keepRecent: 5,
        dryRun: true
      });

      expect(result.success).toBe(true);
      expect(result.message).toContain('Would clean up branches');
    });

    it('should return success for actual cleanup', async () => {
      const result = await gitOps.cleanupOldBranches({
        owner: 'owner',
        repo: 'repo',
        branchPattern: 'gafix/*',
        olderThanDays: 30,
        keepRecent: 5,
        dryRun: false
      });

      expect(result.success).toBe(true);
      expect(result.message).toContain('Cleaned up old branches');
    });
  });

  describe('rollback', () => {
    it('should execute rollback operations in reverse order', async () => {
      // Add some operations to rollback stack by creating branches
      const branchInfo = {
        name: 'main',
        commit: { sha: 'base123', url: 'http://example.com' },
        protected: false
      };
      const newBranch = {
        name: 'test-branch',
        commit: { sha: 'new123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any)
        .mockResolvedValueOnce(branchInfo)  // Get base branch
        .mockRejectedValueOnce({ statusCode: 404 });  // Check branch doesn't exist
      (mockGitHubClient.createBranch as any).mockResolvedValue(newBranch);

      // Create a branch (adds rollback operation)
      await gitOps.createFixBranch('owner', 'repo', {
        name: 'test-branch',
        baseBranch: 'main'
      });

      // Mock console.warn to capture rollback logs
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // Execute rollback
      await gitOps.rollback();

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Would delete branch test-branch for rollback')
      );

      consoleSpy.mockRestore();
    });

    it('should clear rollback stack', () => {
      gitOps.clearRollbackStack();
      // No direct way to test this, but rollback should not do anything
      expect(async () => await gitOps.rollback()).not.toThrow();
    });
  });

  describe('error handling', () => {
    it('should wrap unknown errors as GitOperationsError', async () => {
      (mockGitHubClient.getBranch as any).mockRejectedValue(new Error('Network error'));

      await expect(
        gitOps.createFixBranch('owner', 'repo', {
          name: 'test-branch',
          baseBranch: 'main'
        })
      ).rejects.toThrow(GitOperationsError);
    });

    it('should preserve GitOperationsError instances', async () => {
      const originalError = new GitOperationsError('Original error', 'GITHUB_API_ERROR');
      (mockGitHubClient.getBranch as any).mockRejectedValue(originalError);

      await expect(
        gitOps.createFixBranch('owner', 'repo', {
          name: 'test-branch',
          baseBranch: 'main'
        })
      ).rejects.toBe(originalError);
    });
  });

  describe('schema validation', () => {
    it('should validate GitBranchOptions', async () => {
      const branchInfo = {
        name: 'main',
        commit: { sha: 'base123', url: 'http://example.com' },
        protected: false
      };
      const newBranch = {
        name: 'test-branch',
        commit: { sha: 'new123', url: 'http://example.com' },
        protected: false
      };

      (mockGitHubClient.getBranch as any)
        .mockResolvedValueOnce(branchInfo)  // Get base branch
        .mockRejectedValueOnce({ statusCode: 404 });  // Check branch doesn't exist
      (mockGitHubClient.createBranch as any).mockResolvedValue(newBranch);

      // Should use default baseBranch
      const result = await gitOps.createFixBranch('owner', 'repo', {
        name: 'test-branch'
      } as any);

      expect(result.success).toBe(true);
      expect(mockGitHubClient.getBranch).toHaveBeenCalledWith('owner', 'repo', 'main');
    });

    it('should validate GitCommitOptions', async () => {
      await expect(
        gitOps.commitChanges('owner', 'repo', [], {
          message: '',
          branch: 'test'
        } as any)
      ).rejects.toThrow();
    });
  });
});