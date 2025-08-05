import type { ErrorCode } from './types.js';

export class GafixError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'GafixError';
  }
}

export class WebhookValidationError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'WEBHOOK_VALIDATION_FAILED', context);
    this.name = 'WebhookValidationError';
  }
}

export class GitHubAPIError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'GITHUB_API_ERROR', context);
    this.name = 'GitHubAPIError';
  }
}

export class AIProviderError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'AI_PROVIDER_ERROR', context);
    this.name = 'AIProviderError';
  }
}

export class ConfigValidationError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'CONFIG_VALIDATION_ERROR', context);
    this.name = 'ConfigValidationError';
  }
}

export class AnalysisFailedError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'ANALYSIS_FAILED', context);
    this.name = 'AnalysisFailedError';
  }
}

export class RateLimitError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'API_RATE_LIMITED', context);
    this.name = 'RateLimitError';
  }
}

export class FixGenerationError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'FIX_GENERATION_FAILED', context);
    this.name = 'FixGenerationError';
  }
}

export class InvalidWebhookPayloadError extends GafixError {
  constructor(message: string, context?: unknown) {
    super(message, 'INVALID_WEBHOOK_PAYLOAD', context);
    this.name = 'InvalidWebhookPayloadError';
  }
}