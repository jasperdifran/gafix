import { describe, it, expect } from 'vitest';
import { PRGenerator } from './pr-generator.js';
import type {
  FailureAnalysis,
  GeneratedFix,
  UnifiedDiff,
  WorkflowRun,
  GitHubRepository
} from './types.js';

describe('PRGenerator', () => {
  const mockFailure: FailureAnalysis = {
    id: 'failure-123',
    failure_type: 'test_failure',
    subcategory: 'assertion_failure',
    severity: 'medium',
    title: 'Test assertion failed',
    description: 'Expected value to be true but was false',
    error_message: 'AssertionError: Expected true but got false',
    confidence_score: 0.8,
    analyzed_at: new Date().toISOString()
  };

  const mockFix: GeneratedFix = {
    id: 'fix-456',
    failure_id: 'failure-123',
    file_path: 'src/utils/validator.ts',
    changes: [
      {
        type: 'replace',
        start_line: 15,
        end_line: 15,
        new_content: '  return value === true;',
        original_content: '  return value === false;'
      }
    ],
    reasoning: 'Fixed assertion logic to return correct boolean value',
    confidence: 0.75,
    requires_human_review: false,
    potential_impacts: ['May affect other validation logic'],
    generated_by: 'claude:sonnet-3.5',
    generated_at: new Date().toISOString(),
    validation_status: 'passed'
  };

  const mockDiff: UnifiedDiff = {
    file_path: 'src/utils/validator.ts',
    original_content: 'function validate(value) {\n  return value === false;\n}',
    modified_content: 'function validate(value) {\n  return value === true;\n}',
    diff_lines: [
      {
        type: 'context',
        content: 'function validate(value) {',
        line_number_old: 1,
        line_number_new: 1
      },
      {
        type: 'deletion',
        content: '  return value === false;',
        line_number_old: 2,
        line_number_new: undefined
      },
      {
        type: 'addition',
        content: '  return value === true;',
        line_number_old: undefined,
        line_number_new: 2
      },
      {
        type: 'context',
        content: '}',
        line_number_old: 3,
        line_number_new: 3
      }
    ],
    stats: {
      additions: 1,
      deletions: 1,
      total_changes: 2
    },
    generated_at: new Date().toISOString()
  };

  const mockWorkflowRun: WorkflowRun = {
    id: 123456,
    name: 'CI Tests',
    node_id: 'WFR_kwDOGKj-Hs4AAAAB',
    head_branch: 'main',
    head_sha: 'abc123',
    path: '.github/workflows/ci.yml',
    display_title: 'Fix validator logic',
    run_number: 42,
    event: 'push',
    status: 'completed',
    conclusion: 'failure',
    workflow_id: 789,
    url: 'https://api.github.com/repos/owner/repo/actions/runs/123456',
    html_url: 'https://github.com/owner/repo/actions/runs/123456',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    run_started_at: new Date().toISOString()
  };

  const mockRepository: GitHubRepository = {
    id: 654321,
    name: 'test-repo',
    full_name: 'owner/test-repo',
    owner: {
      id: 12345,
      login: 'owner',
      avatar_url: 'https://github.com/avatars/owner',
      html_url: 'https://github.com/owner',
      type: 'User'
    },
    private: false,
    html_url: 'https://github.com/owner/test-repo',
    clone_url: 'https://github.com/owner/test-repo.git',
    default_branch: 'main'
  };

  it('should create a PRGenerator instance', () => {
    const generator = new PRGenerator();
    expect(generator).toBeInstanceOf(PRGenerator);
  });

  it('should have a default template', () => {
    const generator = new PRGenerator();
    const templates = generator.listTemplates();
    expect(templates).toHaveLength(1);
    expect(templates[0]?.id).toBe('default');
  });

  it('should generate a PR description', async () => {
    const generator = new PRGenerator();
    const context = {
      failure: mockFailure,
      fix: mockFix,
      diff: mockDiff,
      workflowRun: mockWorkflowRun,
      repository: mockRepository,
      branchName: 'gafix/fix-test-failure'
    };

    const result = await generator.generatePRDescription(context);

    expect(result.id).toBeDefined();
    expect(result.failure_id).toBe(mockFailure.id);
    expect(result.fix_id).toBe(mockFix.id);
    expect(result.workflow_run_id).toBe(mockWorkflowRun.id);
    expect(result.title).toContain('Fix test failure');
    expect(result.title).toContain('validator.ts');
    expect(result.body).toContain('## Summary');
    expect(result.body).toContain('## Failure Analysis');
    expect(result.body).toContain('## Fix Explanation');
    expect(result.body).toContain('## Confidence Level');
    expect(result.metadata.confidence_level).toBe('high');
    expect(result.metadata.fix_type).toBe('test_failure');
    expect(result.metadata.affected_files).toContain('src/utils/validator.ts');
  });

  it('should generate appropriate labels', async () => {
    const generator = new PRGenerator();
    const context = {
      failure: mockFailure,
      fix: mockFix,
      diff: mockDiff,
      workflowRun: mockWorkflowRun,
      repository: mockRepository,
      branchName: 'gafix/fix-test-failure'
    };

    const result = await generator.generatePRDescription(context);

    expect(result.metadata.labels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'gafix-generated' }),
        expect.objectContaining({ name: 'test-fix' }),
        expect.objectContaining({ name: 'high-confidence' })
      ])
    );
  });

  it('should include workflow links when enabled', async () => {
    const generator = new PRGenerator();
    const context = {
      failure: mockFailure,
      fix: mockFix,
      diff: mockDiff,
      workflowRun: mockWorkflowRun,
      repository: mockRepository,
      branchName: 'gafix/fix-test-failure'
    };

    const result = await generator.generatePRDescription(context, {
      include_workflow_links: true
    });

    expect(result.body).toContain('## Related Workflow');
    expect(result.body).toContain(mockWorkflowRun.html_url);
    expect(result.body).toContain(`#${mockWorkflowRun.run_number}`);
  });

  it('should mark low confidence fixes for review', async () => {
    const generator = new PRGenerator();
    const lowConfidenceFix = { ...mockFix, confidence: 0.4, requires_human_review: true };
    const context = {
      failure: mockFailure,
      fix: lowConfidenceFix,
      diff: mockDiff,
      workflowRun: mockWorkflowRun,
      repository: mockRepository,
      branchName: 'gafix/fix-test-failure'
    };

    const result = await generator.generatePRDescription(context);

    expect(result.metadata.confidence_level).toBe('low');
    expect(result.metadata.labels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'low-confidence' }),
        expect.objectContaining({ name: 'needs-review' })
      ])
    );
    expect(result.body).toContain('Human review recommended');
  });
});