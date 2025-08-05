import { z } from 'zod';

// Error Types
export const ErrorCodeSchema = z.enum([
  'WEBHOOK_VALIDATION_FAILED',
  'API_RATE_LIMITED', 
  'FIX_GENERATION_FAILED',
  'GITHUB_API_ERROR',
  'AI_PROVIDER_ERROR',
  'CONFIG_VALIDATION_ERROR',
  'ANALYSIS_FAILED',
  'INVALID_WEBHOOK_PAYLOAD',
  'LOG_DOWNLOAD_FAILED',
  'LOG_PARSE_FAILED',
  'LOG_CACHE_ERROR',
  'LOG_TOO_LARGE',
  'LOG_TIMEOUT',
  'DIFF_GENERATION_FAILED',
  'CODE_VALIDATION_FAILED',
  'FIX_ROLLBACK_FAILED',
  'CONFIDENCE_CALCULATION_FAILED',
  'FILE_READ_ERROR',
  'FILE_WRITE_ERROR'
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

// GitHub Webhook Common Schema
export const GitHubUserSchema = z.object({
  id: z.number(),
  login: z.string(),
  avatar_url: z.string().url(),
  html_url: z.string().url(),
  type: z.string()
});

export const GitHubRepositorySchema = z.object({
  id: z.number(),
  name: z.string(),
  full_name: z.string(),
  owner: GitHubUserSchema,
  private: z.boolean(),
  html_url: z.string().url(),
  clone_url: z.string().url(),
  default_branch: z.string()
});

// Workflow Run Schema
export const WorkflowRunSchema = z.object({
  id: z.number(),
  name: z.string(),
  node_id: z.string(),
  head_branch: z.string().nullable(),
  head_sha: z.string(),
  path: z.string(),
  display_title: z.string(),
  run_number: z.number(),
  event: z.string(),
  status: z.enum(['requested', 'in_progress', 'completed', 'queued', 'waiting']),
  conclusion: z.enum(['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required']).nullable(),
  workflow_id: z.number(),
  url: z.string().url(),
  html_url: z.string().url(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  run_started_at: z.string().datetime().nullable()
});

export const WorkflowRunWebhookSchema = z.object({
  action: z.enum(['requested', 'in_progress', 'completed']),
  workflow_run: WorkflowRunSchema,
  repository: GitHubRepositorySchema,
  sender: GitHubUserSchema
});

// Check Run Schema
export const CheckRunSchema = z.object({
  id: z.number(),
  name: z.string(),
  node_id: z.string(),
  head_sha: z.string(),
  external_id: z.string().nullable(),
  url: z.string().url(),
  html_url: z.string().url(),
  status: z.enum(['requested', 'in_progress', 'completed', 'queued']),
  conclusion: z.enum(['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required']).nullable(),
  started_at: z.string().datetime().nullable(),
  completed_at: z.string().datetime().nullable()
});

export const CheckRunWebhookSchema = z.object({
  action: z.enum(['created', 'completed', 'rerequested', 'requested_action']),
  check_run: CheckRunSchema,
  repository: GitHubRepositorySchema,
  sender: GitHubUserSchema
});

// Issues Schema
export const IssueSchema = z.object({
  id: z.number(),
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  state_reason: z.enum(['completed', 'not_planned', 'reopened']).nullable(),
  url: z.string().url(),
  html_url: z.string().url(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime()
});

export const IssuesWebhookSchema = z.object({
  action: z.enum(['opened', 'edited', 'deleted', 'closed', 'reopened', 'assigned', 'unassigned', 'labeled', 'unlabeled']),
  issue: IssueSchema,
  repository: GitHubRepositorySchema,
  sender: GitHubUserSchema
});

// Pull Request Schema
export const PullRequestSchema = z.object({
  id: z.number(),
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean(),
  merged: z.boolean(),
  mergeable: z.boolean().nullable(),
  url: z.string().url(),
  html_url: z.string().url(),
  head: z.object({
    ref: z.string(),
    sha: z.string(),
    repo: GitHubRepositorySchema.nullable()
  }),
  base: z.object({
    ref: z.string(),
    sha: z.string(),
    repo: GitHubRepositorySchema
  }),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime()
});

export const PullRequestWebhookSchema = z.object({
  action: z.enum(['opened', 'edited', 'closed', 'reopened', 'assigned', 'unassigned', 'review_requested', 'review_request_removed', 'labeled', 'unlabeled', 'synchronize']),
  pull_request: PullRequestSchema,
  repository: GitHubRepositorySchema,
  sender: GitHubUserSchema
});

// Union of all webhook payloads
export const GitHubWebhookPayloadSchema = z.union([
  WorkflowRunWebhookSchema,
  CheckRunWebhookSchema,
  IssuesWebhookSchema,
  PullRequestWebhookSchema
]);

// Type exports
export type GitHubUser = z.infer<typeof GitHubUserSchema>;
export type GitHubRepository = z.infer<typeof GitHubRepositorySchema>;
export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;
export type WorkflowRunWebhook = z.infer<typeof WorkflowRunWebhookSchema>;
export type CheckRun = z.infer<typeof CheckRunSchema>;
export type CheckRunWebhook = z.infer<typeof CheckRunWebhookSchema>;
export type Issue = z.infer<typeof IssueSchema>;
export type IssuesWebhook = z.infer<typeof IssuesWebhookSchema>;
export type PullRequest = z.infer<typeof PullRequestSchema>;
export type PullRequestWebhook = z.infer<typeof PullRequestWebhookSchema>;
export type GitHubWebhookPayload = z.infer<typeof GitHubWebhookPayloadSchema>;

// Failure Analysis Types
export const FailureSeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);

export const FailureTypeSchema = z.enum([
  'test_failure',
  'build_failure', 
  'linting_error',
  'type_error',
  'runtime_error',
  'dependency_error',
  'configuration_error',
  'security_vulnerability',
  'syntax_error',
  'import_error',
  'formatting_error'
]);

export const FailureLocationSchema = z.object({
  file_path: z.string(),
  line_number: z.number().optional(),
  column_number: z.number().optional(),
  function_name: z.string().optional()
});

// Failure classification confidence factors
export const FailureClassificationFactorsSchema = z.object({
  pattern_match_strength: z.number().min(0).max(1),
  context_relevance: z.number().min(0).max(1),
  location_specificity: z.number().min(0).max(1),
  error_message_clarity: z.number().min(0).max(1),
  stack_trace_quality: z.number().min(0).max(1)
});

// Failure subcategories for more specific classification
export const FailureSubcategorySchema = z.enum([
  // Test failure subcategories
  'assertion_failure',
  'timeout_failure',
  'setup_teardown_failure',
  'mock_failure',
  
  // Build failure subcategories
  'compilation_error',
  'bundling_error',
  'asset_processing_error',
  
  // Syntax error subcategories
  'javascript_syntax_error',
  'typescript_syntax_error',
  'json_syntax_error',
  'yaml_syntax_error',
  
  // Import/dependency subcategories
  'missing_module',
  'version_conflict',
  'circular_dependency',
  'invalid_import_path',
  
  // Linting subcategories
  'style_violation',
  'unused_code',
  'deprecated_usage',
  'security_rule_violation',
  
  // Type error subcategories
  'type_mismatch',
  'missing_type_annotation',
  'generic_constraint_violation',
  'null_undefined_error'
]);

export const FailureAnalysisSchema = z.object({
  id: z.string(),
  failure_type: FailureTypeSchema,
  subcategory: FailureSubcategorySchema.optional(),
  severity: FailureSeveritySchema,
  title: z.string(),
  description: z.string(),
  error_message: z.string().optional(),
  stack_trace: z.string().optional(),
  location: FailureLocationSchema.optional(),
  suggested_fix: z.string().optional(),
  confidence_score: z.number().min(0).max(1),
  classification_factors: FailureClassificationFactorsSchema.optional(),
  analyzed_at: z.string().datetime(),
  workflow_run_id: z.number().optional(),
  check_run_id: z.number().optional()
});

export const FailureAnalysisResultSchema = z.object({
  analyses: z.array(FailureAnalysisSchema),
  total_failures: z.number(),
  auto_fixable_count: z.number(),
  analysis_duration_ms: z.number(),
  analyzed_at: z.string().datetime()
});

// Type exports for failure analysis
export type FailureSeverity = z.infer<typeof FailureSeveritySchema>;
export type FailureType = z.infer<typeof FailureTypeSchema>; 
export type FailureSubcategory = z.infer<typeof FailureSubcategorySchema>;
export type FailureClassificationFactors = z.infer<typeof FailureClassificationFactorsSchema>;
export type FailureLocation = z.infer<typeof FailureLocationSchema>;
export type FailureAnalysis = z.infer<typeof FailureAnalysisSchema>;
export type FailureAnalysisResult = z.infer<typeof FailureAnalysisResultSchema>;

// AI Provider Types
export const AIProviderTypeSchema = z.enum(['claude', 'openai', 'custom']);

export const AIModelSchema = z.object({
  provider: AIProviderTypeSchema,
  model_name: z.string(),
  max_tokens: z.number().optional(),
  temperature: z.number().min(0).max(1).optional(),
  capabilities: z.array(z.enum(['code_analysis', 'code_generation', 'fix_suggestion', 'explanation']))
});

export const AIPromptSchema = z.object({
  system_prompt: z.string(),
  user_prompt: z.string(),
  context: z.record(z.string(), z.unknown()).optional()
});

export const AIResponseSchema = z.object({
  content: z.string(),
  confidence: z.number().min(0).max(1).optional(),
  reasoning: z.string().optional(),
  suggested_actions: z.array(z.string()).optional(),
  model_used: z.string(),
  tokens_used: z.number().optional(),
  response_time_ms: z.number(),
  generated_at: z.string().datetime()
});

export const AIFixSuggestionSchema = z.object({
  id: z.string(),
  failure_id: z.string(),
  fix_type: z.enum(['code_change', 'config_change', 'dependency_update', 'documentation']),
  file_path: z.string(),
  original_content: z.string().optional(),
  suggested_content: z.string(),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
  estimated_impact: z.enum(['low', 'medium', 'high']),
  requires_human_review: z.boolean(),
  generated_by: z.string(),
  generated_at: z.string().datetime()
});

// AI Provider Interface (abstract)
export interface AIProvider {
  readonly type: AIProviderType;
  readonly model: AIModel;
  
  analyzeFailure(failure: FailureAnalysis): Promise<AIResponse>;
  generateFix(failure: FailureAnalysis, context?: Record<string, unknown>): Promise<AIFixSuggestion>;
  validateConfiguration(): Promise<boolean>;
  healthCheck(): Promise<boolean>;
}

// Type exports for AI provider
export type AIProviderType = z.infer<typeof AIProviderTypeSchema>;
export type AIModel = z.infer<typeof AIModelSchema>;
export type AIPrompt = z.infer<typeof AIPromptSchema>;
export type AIResponse = z.infer<typeof AIResponseSchema>;
export type AIFixSuggestion = z.infer<typeof AIFixSuggestionSchema>;

// Configuration Schema Types
export const GitHubConfigSchema = z.object({
  app_id: z.number(),
  private_key: z.string(),
  webhook_secret: z.string(),
  installation_id: z.number().optional(),
  base_url: z.string().url().optional()
});

export const AIProviderConfigSchema = z.object({
  provider: AIProviderTypeSchema,
  api_key: z.string(),
  model: z.string().optional(),
  max_tokens: z.number().optional(),
  temperature: z.number().min(0).max(1).optional(),
  endpoint_url: z.string().url().optional()
});

export const DatabaseConfigSchema = z.object({
  type: z.enum(['sqlite', 'postgresql', 'mysql']),
  host: z.string().optional(),
  port: z.number().optional(),
  database: z.string(),
  username: z.string().optional(),
  password: z.string().optional(),
  ssl: z.boolean().optional(),
  connection_string: z.string().optional()
});

export const LoggingConfigSchema = z.object({
  level: z.enum(['debug', 'info', 'warn', 'error']),
  format: z.enum(['json', 'text']),
  output: z.enum(['console', 'file', 'both']),
  file_path: z.string().optional(),
  max_file_size: z.string().optional(),
  max_files: z.number().optional()
});

export const SecurityConfigSchema = z.object({
  allowed_repositories: z.array(z.string()).optional(),
  allowed_users: z.array(z.string()).optional(),
  rate_limit: z.object({
    requests_per_minute: z.number(),
    burst_limit: z.number()
  }).optional(),
  webhook_validation: z.boolean().default(true),
  require_signed_commits: z.boolean().default(false)
});

export const FeatureFlagsSchema = z.object({
  auto_fix_enabled: z.boolean().default(true),
  analysis_enabled: z.boolean().default(true),
  notification_enabled: z.boolean().default(true),
  dry_run_mode: z.boolean().default(false),
  experimental_features: z.array(z.string()).default([])
});

export const GafixConfigSchema = z.object({
  github: GitHubConfigSchema,
  ai: AIProviderConfigSchema,
  database: DatabaseConfigSchema.optional(),
  logging: LoggingConfigSchema.optional(),
  security: SecurityConfigSchema.optional(),
  features: FeatureFlagsSchema.optional(),
  environment: z.enum(['development', 'staging', 'production']).default('development'),
  port: z.number().default(3000),
  version: z.string()
});

// Type exports for configuration
export type GitHubConfig = z.infer<typeof GitHubConfigSchema>;
export type AIProviderConfig = z.infer<typeof AIProviderConfigSchema>;
export type DatabaseConfig = z.infer<typeof DatabaseConfigSchema>;
export type LoggingConfig = z.infer<typeof LoggingConfigSchema>;
export type SecurityConfig = z.infer<typeof SecurityConfigSchema>;
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>;
export type GafixConfig = z.infer<typeof GafixConfigSchema>;

// Log Types
export const LogSeveritySchema = z.enum(['debug', 'info', 'warn', 'warning', 'error', 'fatal']);

export const LogEntrySchema = z.object({
  timestamp: z.string().datetime(),
  level: LogSeveritySchema,
  message: z.string(),
  job_name: z.string().optional(),
  step_name: z.string().optional(),
  line_number: z.number(),
  raw_line: z.string()
});

export const LogSectionSchema = z.object({
  id: z.string(),
  name: z.string(),
  job_name: z.string(),
  step_name: z.string().optional(),
  start_line: z.number(),
  end_line: z.number(),
  status: z.enum(['success', 'failure', 'skipped', 'cancelled']),
  entries: z.array(LogEntrySchema),
  error_count: z.number(),
  warning_count: z.number(),
  duration_ms: z.number().optional()
});

export const ParsedLogSchema = z.object({
  workflow_run_id: z.number(),
  total_lines: z.number(),
  total_sections: z.number(),
  failure_sections: z.array(LogSectionSchema),
  error_sections: z.array(LogSectionSchema),
  warning_sections: z.array(LogSectionSchema),
  summary: z.object({
    total_errors: z.number(),
    total_warnings: z.number(),
    failed_jobs: z.array(z.string()),
    failed_steps: z.array(z.string())
  }),
  parsed_at: z.string().datetime(),
  parse_duration_ms: z.number()
});

export const LogCacheEntrySchema = z.object({
  workflow_run_id: z.number(),
  cache_key: z.string(),
  raw_logs: z.string(),
  parsed_logs: ParsedLogSchema.optional(),
  file_size: z.number(),
  created_at: z.string().datetime(),
  expires_at: z.string().datetime(),
  access_count: z.number()
});

export const LogDownloadOptionsSchema = z.object({
  stream: z.boolean().optional().default(false),
  cache: z.boolean().optional().default(true),
  parse: z.boolean().optional().default(true),
  max_size_mb: z.number().optional().default(500),
  timeout_ms: z.number().optional().default(30000)
});

export const LogParserOptionsSchema = z.object({
  include_debug: z.boolean().optional().default(false),
  include_info: z.boolean().optional().default(false),
  group_by_job: z.boolean().optional().default(true),
  extract_stack_traces: z.boolean().optional().default(true),
  max_context_lines: z.number().optional().default(10)
});

// Type exports for logs
export type LogSeverity = z.infer<typeof LogSeveritySchema>;
export type LogEntry = z.infer<typeof LogEntrySchema>;
export type LogSection = z.infer<typeof LogSectionSchema>;
export type ParsedLog = z.infer<typeof ParsedLogSchema>;
export type LogCacheEntry = z.infer<typeof LogCacheEntrySchema>;
export type LogDownloadOptions = z.infer<typeof LogDownloadOptionsSchema>;
export type LogParserOptions = z.infer<typeof LogParserOptionsSchema>;

// Context Extractor Types
export const CodeContextSchema = z.object({
  file_path: z.string(),
  start_line: z.number(),
  end_line: z.number(),
  content: z.string(),
  language: z.string().optional(),
  encoding: z.string().optional()
});

export const RelatedFileSchema = z.object({
  file_path: z.string(),
  relation_type: z.enum(['import', 'test', 'config', 'dependency']),
  confidence: z.number().min(0).max(1)
});

export const ContextBundleSchema = z.object({
  id: z.string(),
  failure_id: z.string(),
  primary_context: CodeContextSchema,
  related_contexts: z.array(CodeContextSchema),
  related_files: z.array(RelatedFileSchema),
  total_size_bytes: z.number(),
  extracted_at: z.string().datetime(),
  repository: z.object({
    owner: z.string(),
    name: z.string(),
    ref: z.string()
  })
});

export const ContextExtractionOptionsSchema = z.object({
  context_lines_before: z.number().default(10),
  context_lines_after: z.number().default(10),
  max_file_size_bytes: z.number().default(1024 * 1024), // 1MB
  max_total_size_bytes: z.number().default(10 * 1024 * 1024), // 10MB
  include_related_files: z.boolean().default(true),
  max_related_files: z.number().default(5),
  supported_languages: z.array(z.string()).default(['javascript', 'typescript', 'jsx', 'tsx', 'json', 'yaml', 'yml', 'md'])
});

// Type exports for context extraction
export type CodeContext = z.infer<typeof CodeContextSchema>;
export type RelatedFile = z.infer<typeof RelatedFileSchema>;
export type ContextBundle = z.infer<typeof ContextBundleSchema>;
export type ContextExtractionOptions = z.infer<typeof ContextExtractionOptionsSchema>;

// Prompt Engineering Types
export const FewShotExampleSchema = z.object({
  title: z.string(),
  problem: z.string(),
  solution: z.string(),
  code_before: z.string().optional(),
  code_after: z.string().optional()
});

export const PromptEngineeringSchema = z.object({
  global_constraints: z.string().optional(),
  few_shot_examples: z.record(z.string(), z.array(FewShotExampleSchema)).optional(),
  max_context_tokens: z.number().default(8000),
  enable_iterative_refinement: z.boolean().default(true),
  safety_checks_enabled: z.boolean().default(true)
});

export type FewShotExample = z.infer<typeof FewShotExampleSchema>;
export type PromptEngineering = z.infer<typeof PromptEngineeringSchema>;

// Fix Generation Types
export const CodeChangeTypeSchema = z.enum(['replace', 'insert', 'delete', 'rename']);

export const CodeChangeSchema = z.object({
  type: CodeChangeTypeSchema,
  start_line: z.number(),
  end_line: z.number().optional(),
  new_content: z.string(),
  original_content: z.string().optional()
});

export const GeneratedFixSchema = z.object({
  id: z.string(),
  failure_id: z.string(),
  file_path: z.string(),
  changes: z.array(CodeChangeSchema),
  reasoning: z.string(),
  confidence: z.number().min(0).max(1),
  requires_human_review: z.boolean(),
  potential_impacts: z.array(z.string()),
  generated_by: z.string(),
  generated_at: z.string().datetime(),
  validation_status: z.enum(['pending', 'passed', 'failed']).default('pending')
});

export const DiffLineTypeSchema = z.enum(['context', 'deletion', 'addition']);

export const DiffLineSchema = z.object({
  type: DiffLineTypeSchema,
  content: z.string(),
  line_number_old: z.number().optional(),
  line_number_new: z.number().optional()
});

export const UnifiedDiffSchema = z.object({
  file_path: z.string(),
  original_content: z.string(),
  modified_content: z.string(),
  diff_lines: z.array(DiffLineSchema),
  stats: z.object({
    additions: z.number(),
    deletions: z.number(),
    total_changes: z.number()
  }),
  generated_at: z.string().datetime()
});

export const FixValidationResultSchema = z.object({
  is_valid: z.boolean(),
  syntax_valid: z.boolean(),
  type_check_passed: z.boolean(),
  lint_passed: z.boolean(),
  security_check_passed: z.boolean(),
  errors: z.array(z.object({
    type: z.enum(['syntax', 'type', 'lint', 'security']),
    message: z.string(),
    line: z.number().optional(),
    column: z.number().optional()
  })),
  warnings: z.array(z.string()),
  validated_at: z.string().datetime()
});

export const ConfidenceFactorsSchema = z.object({
  pattern_match_strength: z.number().min(0).max(1),
  context_completeness: z.number().min(0).max(1),
  change_complexity: z.number().min(0).max(1),
  validation_score: z.number().min(0).max(1),
  ai_model_confidence: z.number().min(0).max(1)
});

export const FixRollbackInfoSchema = z.object({
  fix_id: z.string(),
  original_content: z.string(),
  rollback_reason: z.string(),
  rolled_back_at: z.string().datetime(),
  rollback_successful: z.boolean()
});

// Type exports for fix generation
export type CodeChangeType = z.infer<typeof CodeChangeTypeSchema>;
export type CodeChange = z.infer<typeof CodeChangeSchema>;
export type GeneratedFix = z.infer<typeof GeneratedFixSchema>;
export type DiffLineType = z.infer<typeof DiffLineTypeSchema>;
export type DiffLine = z.infer<typeof DiffLineSchema>;
export type UnifiedDiff = z.infer<typeof UnifiedDiffSchema>;
export type FixValidationResult = z.infer<typeof FixValidationResultSchema>;
export type ConfidenceFactors = z.infer<typeof ConfidenceFactorsSchema>;
export type FixRollbackInfo = z.infer<typeof FixRollbackInfoSchema>;

// PR Generation Types
export const PRLabelCategorySchema = z.enum([
  'bug-fix',
  'feature',
  'improvement',
  'security',
  'dependency',
  'build',
  'test',
  'documentation',
  'config',
  'refactor'
]);

export const PRLabelSchema = z.object({
  name: z.string(),
  color: z.string(),
  description: z.string().optional(),
  category: PRLabelCategorySchema
});

export const PRConfidenceLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);

export const PRMetadataSchema = z.object({
  confidence_level: PRConfidenceLevelSchema,
  fix_type: FailureTypeSchema,
  affected_files: z.array(z.string()),
  estimated_impact: z.enum(['minimal', 'moderate', 'significant', 'major']),
  requires_manual_testing: z.boolean(),
  labels: z.array(PRLabelSchema),
  reviewers_suggested: z.array(z.string()).optional(),
  milestone: z.string().optional()
});

export const PRSectionSchema = z.object({
  title: z.string(),
  content: z.string(),
  required: z.boolean().default(false),
  order: z.number()
});

export const PRTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  failure_types: z.array(FailureTypeSchema),
  sections: z.array(PRSectionSchema),
  default_labels: z.array(PRLabelSchema),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime()
});

export const GeneratedPRDescriptionSchema = z.object({
  id: z.string(),
  failure_id: z.string(),
  fix_id: z.string(),
  workflow_run_id: z.number(),
  title: z.string(),
  body: z.string(),
  metadata: PRMetadataSchema,
  template_used: z.string(),
  generated_at: z.string().datetime(),
  context: z.object({
    repository: z.object({
      owner: z.string(),
      name: z.string(),
      branch: z.string()
    }),
    workflow: z.object({
      name: z.string(),
      path: z.string(),
      run_url: z.string().url()
    }),
    failure_context: z.object({
      error_message: z.string().optional(),
      failed_step: z.string().optional(),
      log_excerpt: z.string().optional()
    })
  })
});

export const PRGenerationOptionsSchema = z.object({
  include_failure_context: z.boolean().default(true),
  include_confidence_section: z.boolean().default(true),
  include_testing_notes: z.boolean().default(true),
  include_workflow_links: z.boolean().default(true),
  max_body_length: z.number().default(65536),
  template_id: z.string().optional(),
  custom_labels: z.array(PRLabelSchema).optional(),
  draft_mode: z.boolean().default(false)
});

// Type exports for PR generation
export type PRLabelCategory = z.infer<typeof PRLabelCategorySchema>;
export type PRLabel = z.infer<typeof PRLabelSchema>;
export type PRConfidenceLevel = z.infer<typeof PRConfidenceLevelSchema>;
export type PRMetadata = z.infer<typeof PRMetadataSchema>;
export type PRSection = z.infer<typeof PRSectionSchema>;
export type PRTemplate = z.infer<typeof PRTemplateSchema>;
export type GeneratedPRDescription = z.infer<typeof GeneratedPRDescriptionSchema>;
export type PRGenerationOptions = z.infer<typeof PRGenerationOptionsSchema>;