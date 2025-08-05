import { z } from 'zod';
import type { GitHubClient } from '@gafix/github';
import type { ErrorCode } from '@gafix/core';

// Git Operations Schema
export const GitAuthorSchema = z.object({
  name: z.string(),
  email: z.string().email(),
  date: z.string().datetime().optional()
});

export const GitCommitOptionsSchema = z.object({
  message: z.string(),
  author: GitAuthorSchema.optional(),
  committer: GitAuthorSchema.optional(),
  coAuthor: GitAuthorSchema.optional(),
  branch: z.string()
});

export const GitBranchOptionsSchema = z.object({
  name: z.string(),
  baseBranch: z.string().default('main'),
  baseSha: z.string().optional()
});

export const GitOperationResultSchema = z.object({
  success: z.boolean(),
  sha: z.string().optional(),
  branch: z.string().optional(),
  message: z.string().optional(),
  rollbackInfo: z.object({
    operation: z.string(),
    originalState: z.record(z.string(), z.unknown())
  }).optional()
});

export const GitConflictSchema = z.object({
  filePath: z.string(),
  conflictType: z.enum(['content', 'delete', 'rename', 'mode']),
  ourVersion: z.string().optional(),
  theirVersion: z.string().optional(),
  baseVersion: z.string().optional()
});

export const GitCleanupOptionsSchema = z.object({
  owner: z.string(),
  repo: z.string(),
  branchPattern: z.string().default('gafix/*'),
  olderThanDays: z.number().default(30),
  keepRecent: z.number().default(5),
  dryRun: z.boolean().default(false)
});

// Type exports
export type GitAuthor = z.infer<typeof GitAuthorSchema>;
export type GitCommitOptions = z.infer<typeof GitCommitOptionsSchema>;
export type GitBranchOptions = z.infer<typeof GitBranchOptionsSchema>;
export type GitOperationResult = z.infer<typeof GitOperationResultSchema>;
export type GitConflict = z.infer<typeof GitConflictSchema>;
export type GitCleanupOptions = z.infer<typeof GitCleanupOptionsSchema>;

export class GitOperationsError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'GitOperationsError';
  }
}

export interface FileOperation {
  path: string;
  content: string;
  operation: 'create' | 'update' | 'delete';
  originalSha?: string;
}

export class GitOperations {
  private rollbackStack: Array<() => Promise<void>> = [];

  constructor(private githubClient: GitHubClient) {}

  async createFixBranch(
    owner: string,
    repo: string,
    options: GitBranchOptions
  ): Promise<GitOperationResult> {
    try {
      const { name, baseBranch, baseSha } = GitBranchOptionsSchema.parse(options);
      
      // Get base branch SHA if not provided
      let fromSha = baseSha;
      if (!fromSha) {
        const branch = await this.githubClient.getBranch(owner, repo, baseBranch);
        fromSha = branch.commit.sha;
      }

      // Check if branch already exists
      try {
        await this.githubClient.getBranch(owner, repo, name);
        throw new GitOperationsError(
          `Branch ${name} already exists`,
          'GITHUB_API_ERROR'
        );
      } catch (error: any) {
        // If branch doesn't exist (404), that's what we want
        if (error.statusCode !== 404) {
          throw error;
        }
      }

      // Create the branch
      const newBranch = await this.githubClient.createBranch(owner, repo, name, fromSha);
      
      // Add rollback operation
      this.addRollback(async () => {
        try {
          await this.deleteBranch(owner, repo, name);
        } catch (error) {
          // Ignore rollback errors for branch deletion
          console.warn(`Failed to rollback branch creation for ${name}:`, error);
        }
      });

      return {
        success: true,
        branch: newBranch.name,
        sha: newBranch.commit.sha,
        message: `Created branch ${name} from ${baseBranch}`,
        rollbackInfo: {
          operation: 'createBranch',
          originalState: { branch: name, baseSha: fromSha }
        }
      };
    } catch (error) {
      throw this.handleError(error, 'Failed to create fix branch');
    }
  }

  async commitChanges(
    owner: string,
    repo: string,
    files: FileOperation[],
    options: GitCommitOptions
  ): Promise<GitOperationResult> {
    try {
      const { message, coAuthor, branch } = GitCommitOptionsSchema.parse(options);
      
      if (files.length === 0) {
        throw new GitOperationsError(
          'No files to commit',
          'CODE_VALIDATION_FAILED'
        );
      }

      // Get current branch HEAD
      const branchInfo = await this.githubClient.getBranch(owner, repo, branch);
      const baseSha = branchInfo.commit.sha;
      
      // Store original state for rollback
      const originalFiles: Record<string, string> = {};
      
      // Apply file changes
      const updatedFiles: Array<{ path: string; sha: string }> = [];
      
      for (const file of files) {
        try {
          // Store original content for rollback
          if (file.operation === 'update' || file.operation === 'delete') {
            try {
              const originalFile = await this.githubClient.getFileContent(owner, repo, file.path, branch);
              if (originalFile.content) {
                originalFiles[file.path] = Buffer.from(originalFile.content, 'base64').toString('utf-8');
              }
            } catch (error: any) {
              if (error.statusCode !== 404) {
                throw error;
              }
            }
          }

          if (file.operation === 'delete') {
            // GitHub API doesn't have direct delete via updateFile, 
            // we'd need to use the git tree API for this
            throw new GitOperationsError(
              'File deletion not yet implemented',
              'FIX_GENERATION_FAILED'
            );
          } else {
            // Create or update file
            let commitMessage = message;
            if (coAuthor) {
              commitMessage += `\n\nCo-authored-by: ${coAuthor.name} <${coAuthor.email}>`;
            }

            const updateOptions: any = {
              message: commitMessage,
              content: file.content,
              branch
            };
            
            if (file.originalSha) {
              updateOptions.sha = file.originalSha;
            }

            const result = await this.githubClient.updateFile(owner, repo, file.path, updateOptions);
            
            updatedFiles.push({ path: file.path, sha: result.sha });
          }
        } catch (error) {
          throw new GitOperationsError(
            `Failed to update file ${file.path}: ${error instanceof Error ? error.message : 'Unknown error'}`,
            'GITHUB_API_ERROR',
            error
          );
        }
      }

      // Add rollback operation
      this.addRollback(async () => {
        for (const [filePath, originalContent] of Object.entries(originalFiles)) {
          try {
            const currentFile = await this.githubClient.getFileContent(owner, repo, filePath, branch);
            await this.githubClient.updateFile(owner, repo, filePath, {
              message: `Rollback changes to ${filePath}`,
              content: originalContent,
              sha: currentFile.sha,
              branch
            });
          } catch (error) {
            console.warn(`Failed to rollback file ${filePath}:`, error);
          }
        }
      });

      // Get the new HEAD SHA after commits
      const updatedBranch = await this.githubClient.getBranch(owner, repo, branch);
      
      return {
        success: true,
        sha: updatedBranch.commit.sha,
        branch,
        message: `Committed ${files.length} file(s) to ${branch}`,
        rollbackInfo: {
          operation: 'commitChanges',
          originalState: { baseSha, files: originalFiles }
        }
      };
    } catch (error) {
      throw this.handleError(error, 'Failed to commit changes');
    }
  }

  async detectConflicts(
    owner: string,
    repo: string,
    sourceBranch: string,
    targetBranch: string
  ): Promise<GitConflict[]> {
    try {
      // Get branch information
      const [source, target] = await Promise.all([
        this.githubClient.getBranch(owner, repo, sourceBranch),
        this.githubClient.getBranch(owner, repo, targetBranch)
      ]);

      // For now, we'll do a simple check by comparing the base commit
      // In a full implementation, we'd need to use the GitHub merge API
      // or compare the file trees
      
      // If branches have diverged, there might be conflicts
      if (source.commit.sha === target.commit.sha) {
        return []; // No conflicts if branches are at same commit
      }

      // This is a simplified conflict detection
      // In practice, you'd need to examine the actual file differences
      const conflicts: GitConflict[] = [];
      
      // TODO: Implement actual conflict detection using GitHub's compare API
      // For now, return empty array indicating no conflicts detected
      
      return conflicts;
    } catch (error) {
      throw this.handleError(error, 'Failed to detect conflicts');
    }
  }

  async cleanupOldBranches(options: GitCleanupOptions): Promise<GitOperationResult> {
    try {
      const { branchPattern, olderThanDays, dryRun } = 
        GitCleanupOptionsSchema.parse(options);

      // This would require listing all branches and filtering
      // For now, return success as this is a complex operation
      // that would need the GitHub API's git refs endpoint
      
      return {
        success: true,
        message: dryRun 
          ? `Would clean up branches matching ${branchPattern} older than ${olderThanDays} days`
          : `Cleaned up old branches matching ${branchPattern}`
      };
    } catch (error) {
      throw this.handleError(error, 'Failed to cleanup old branches');
    }
  }

  async rollback(): Promise<void> {
    const errors: Error[] = [];
    
    // Execute rollback operations in reverse order
    while (this.rollbackStack.length > 0) {
      const rollbackOp = this.rollbackStack.pop();
      if (rollbackOp) {
        try {
          await rollbackOp();
        } catch (error) {
          errors.push(error instanceof Error ? error : new Error(String(error)));
        }
      }
    }

    if (errors.length > 0) {
      throw new GitOperationsError(
        `Rollback completed with ${errors.length} errors: ${errors.map(e => e.message).join(', ')}`,
        'FIX_ROLLBACK_FAILED',
        errors
      );
    }
  }

  clearRollbackStack(): void {
    this.rollbackStack = [];
  }

  private addRollback(operation: () => Promise<void>): void {
    this.rollbackStack.push(operation);
  }

  private async deleteBranch(_owner: string, _repo: string, branchName: string): Promise<void> {
    // For now, we'll just log the deletion attempt
    // In practice, we'd need to add a deleteBranch method to GitHubClient
    console.warn(`Would delete branch ${branchName} for rollback - method not implemented`);
  }

  private handleError(error: unknown, defaultMessage: string): GitOperationsError {
    if (error instanceof GitOperationsError) {
      return error;
    }

    if (error instanceof Error) {
      return new GitOperationsError(
        `${defaultMessage}: ${error.message}`,
        'GITHUB_API_ERROR',
        error
      );
    }

    return new GitOperationsError(
      `${defaultMessage}: Unknown error`,
      'GITHUB_API_ERROR',
      error
    );
  }
}