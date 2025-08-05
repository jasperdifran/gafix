# @gafix/ai - AI Provider Interface

This package provides a flexible, provider-agnostic interface for AI services in GAFIX. It supports multiple AI providers with a consistent API for code analysis and fix generation.

## Features

- **Provider-agnostic interface**: Support for Claude, OpenAI, and custom providers
- **Configuration validation**: Strict TypeScript validation with Zod schemas
- **Token counting and cost estimation**: Track usage and costs across providers
- **Prompt template system**: Structured, reusable prompt templates
- **Comprehensive testing**: Full test coverage with mocks and validation

## Quick Start

### Installation

```bash
yarn add @gafix/ai
```

### Basic Usage

```typescript
import { ProviderFactory } from '@gafix/ai';

// Create provider from configuration
const config = {
  provider: 'claude' as const,
  api_key: process.env.ANTHROPIC_API_KEY,
  model: 'claude-3-5-sonnet-20241022',
  max_tokens: 4096,
  temperature: 0.7
};

const provider = await ProviderFactory.createProvider(config);

// Analyze a failure
const failure = {
  id: 'test-failure',
  failure_type: 'test_failure',
  severity: 'medium',
  title: 'Unit test failing',
  description: 'Test case is asserting incorrect value',
  error_message: 'Expected 5 but got 3',
  analyzed_at: new Date().toISOString()
};

const analysis = await provider.analyzeFailure(failure);
console.log('Analysis:', analysis.content);

// Generate a fix
const fix = await provider.generateFix(failure);
console.log('Suggested fix:', fix.suggested_content);
console.log('Confidence:', fix.confidence);
```

### Provider Factory

The `ProviderFactory` handles provider creation and validation:

```typescript
import { ProviderFactory } from '@gafix/ai';

// Check supported providers
const supported = ProviderFactory.getSupportedProviders();
console.log('Supported providers:', supported); // ['claude']

// Validate configuration
const validation = await ProviderFactory.validateConfig(config);
if (!validation.valid) {
  console.error('Config errors:', validation.errors);
}

// Create from environment variables
const provider = await ProviderFactory.createProvider(
  ProviderFactory.createConfigFromEnv()
);
```

### Prompt Templates

Use structured prompt templates for consistent AI interactions:

```typescript
import { promptTemplateManager } from '@gafix/ai';

// Get available templates
const templates = promptTemplateManager.listTemplates();
console.log('Available templates:', templates.map(t => t.name));

// Render a template
const rendered = promptTemplateManager.renderTemplate('failure_analysis', {
  failure_type: 'test_failure',
  severity: 'high',
  title: 'Critical test failure',
  description: 'Authentication test is failing',
  error_message: 'Token validation failed',
  stack_trace: 'at AuthService.validate (auth.ts:42)',
  location: 'src/auth.ts:42',
  suggested_fix: 'Check token expiry logic'
});

if (rendered) {
  console.log('System prompt:', rendered.system);
  console.log('User prompt:', rendered.user);
}
```

### Custom Templates

Register your own prompt templates:

```typescript
import { promptTemplateManager } from '@gafix/ai';

const customTemplate = {
  name: 'custom_analysis',
  system_prompt: 'You are a specialized code reviewer',
  user_prompt_template: 'Review this {{language}} code in {{file_path}}:\n\n{{code}}',
  variables: ['language', 'file_path', 'code'],
  description: 'Custom code review template'
};

promptTemplateManager.registerTemplate(customTemplate);

// Use the custom template
const result = promptTemplateManager.renderTemplate('custom_analysis', {
  language: 'TypeScript',
  file_path: 'src/utils.ts',
  code: 'export const add = (a: number, b: number) => a + b;'
});
```

### Token Counting and Cost Estimation

Track usage and estimate costs:

```typescript
// Count tokens in text
const tokenCount = await provider.countTokens('This is sample text for analysis');
console.log('Token count:', tokenCount);

// Estimate costs
const cost = provider.estimateCost(1000, 500); // input tokens, output tokens
console.log('Estimated cost:', {
  input: `$${cost.input_cost_usd.toFixed(4)}`,
  output: `$${cost.output_cost_usd.toFixed(4)}`,
  total: `$${cost.total_cost_usd.toFixed(4)}`
});
```

## Environment Variables

The package supports configuration via environment variables:

```bash
# Claude (Anthropic)
ANTHROPIC_API_KEY=your_anthropic_api_key
CLAUDE_MODEL=claude-3-5-sonnet-20241022
CLAUDE_MAX_TOKENS=4096
CLAUDE_TEMPERATURE=0.7
CLAUDE_ENDPOINT_URL=https://api.anthropic.com

# OpenAI (when implemented)
OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-4
OPENAI_MAX_TOKENS=4096
OPENAI_TEMPERATURE=0.7
OPENAI_ENDPOINT_URL=https://api.openai.com
```

## Error Handling

The package provides specific error types for different failure scenarios:

```typescript
import { ProviderConfigurationError } from '@gafix/ai';

try {
  const provider = await ProviderFactory.createProvider(invalidConfig);
} catch (error) {
  if (error instanceof ProviderConfigurationError) {
    console.error('Configuration error:', error.message);
    console.error('Error code:', error.code);
  }
}
```

## Provider Implementation

To implement a custom provider, extend the `BaseAIProvider` class:

```typescript
import { BaseAIProvider } from '@gafix/ai';
import type { AIProviderType, AIModel } from '@gafix/core';

export class CustomProvider extends BaseAIProvider {
  readonly type: AIProviderType = 'custom';
  readonly model: AIModel = {
    provider: 'custom',
    model_name: 'custom-model',
    capabilities: ['code_analysis', 'code_generation']
  };

  async analyzeFailure(failure: FailureAnalysis): Promise<AIResponse> {
    // Implementation here
  }

  async generateFix(failure: FailureAnalysis, context?: Record<string, unknown>): Promise<AIFixSuggestion> {
    // Implementation here
  }

  async validateConfiguration(): Promise<boolean> {
    // Implementation here
  }

  async healthCheck(): Promise<boolean> {
    // Implementation here
  }

  async countTokens(text: string): Promise<number> {
    // Implementation here
  }

  estimateCost(inputTokens: number, outputTokens: number): CostEstimation {
    // Implementation here
  }
}
```

## Security Considerations

- **API keys are never logged**: All providers implement secure logging
- **Input validation**: All inputs are validated with Zod schemas
- **Rate limiting**: Providers respect API rate limits
- **Sandboxed execution**: Generated code suggestions are not executed

## Development

```bash
# Install dependencies
yarn install

# Build the package
yarn build

# Run tests
yarn test

# Run tests with coverage
yarn test --coverage

# Type checking
yarn typecheck
```

## License

This package is part of the GAFIX project and follows the same license terms.