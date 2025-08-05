import { z } from 'zod';
import type { AIProvider, AIProviderConfig, AIProviderType } from '@gafix/core';
import { ClaudeProvider } from './claude-provider.js';

export const ProviderConfigValidationSchema = z.object({
  provider: z.enum(['claude', 'openai', 'custom']),
  api_key: z.string().min(1, 'API key is required'),
  model: z.string().optional(),
  max_tokens: z.number().min(1).max(100000).optional(),
  temperature: z.number().min(0).max(1).optional(),
  endpoint_url: z.string().url().optional()
});

export type ValidatedProviderConfig = z.infer<typeof ProviderConfigValidationSchema>;

export class ProviderConfigurationError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'ProviderConfigurationError';
  }
}

export class ProviderFactory {
  private static supportedProviders: Set<AIProviderType> = new Set(['claude']);
  
  static async createProvider(config: AIProviderConfig): Promise<AIProvider> {
    // Validate configuration
    const validationResult = ProviderConfigValidationSchema.safeParse(config);
    if (!validationResult.success) {
      throw new ProviderConfigurationError(
        `Invalid provider configuration: ${validationResult.error.issues.map(i => i.message).join(', ')}`,
        'INVALID_CONFIG'
      );
    }
    
    const validatedConfig = validationResult.data;
    
    // Check if provider is supported
    if (!this.supportedProviders.has(validatedConfig.provider)) {
      throw new ProviderConfigurationError(
        `Unsupported provider: ${validatedConfig.provider}. Supported providers: ${Array.from(this.supportedProviders).join(', ')}`,
        'UNSUPPORTED_PROVIDER'
      );
    }
    
    // Create provider instance
    let provider: AIProvider;
    
    switch (validatedConfig.provider) {
      case 'claude':
        provider = new ClaudeProvider(validatedConfig);
        break;
      case 'openai':
        throw new ProviderConfigurationError(
          'OpenAI provider not yet implemented',
          'NOT_IMPLEMENTED'
        );
      case 'custom':
        throw new ProviderConfigurationError(
          'Custom provider not yet implemented',
          'NOT_IMPLEMENTED'
        );
      default:
        throw new ProviderConfigurationError(
          `Unknown provider: ${validatedConfig.provider}`,
          'UNKNOWN_PROVIDER'
        );
    }
    
    // Validate provider configuration
    try {
      const isValid = await provider.validateConfiguration();
      if (!isValid) {
        throw new ProviderConfigurationError(
          `Provider configuration validation failed for ${validatedConfig.provider}`,
          'CONFIG_VALIDATION_FAILED'
        );
      }
    } catch (error) {
      if (error instanceof ProviderConfigurationError) {
        throw error;
      }
      throw new ProviderConfigurationError(
        `Failed to validate provider configuration: ${error instanceof Error ? error.message : String(error)}`,
        'VALIDATION_ERROR'
      );
    }
    
    return provider;
  }
  
  static getSupportedProviders(): AIProviderType[] {
    return Array.from(this.supportedProviders);
  }
  
  static isProviderSupported(provider: AIProviderType): boolean {
    return this.supportedProviders.has(provider);
  }
  
  static async validateConfig(config: AIProviderConfig): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];
    
    // Schema validation
    const validationResult = ProviderConfigValidationSchema.safeParse(config);
    if (!validationResult.success) {
      errors.push(...validationResult.error.issues.map(i => i.message));
    }
    
    // Provider support check
    if (!this.supportedProviders.has(config.provider)) {
      errors.push(`Unsupported provider: ${config.provider}`);
    }
    
    // Environment-specific validation
    if (!config.api_key && !process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY) {
      errors.push('No API key provided in config or environment variables');
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }
  
  static createConfigFromEnv(): AIProviderConfig {
    // Try to create config from environment variables
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;
    
    if (anthropicKey) {
      return {
        provider: 'claude',
        api_key: anthropicKey,
        model: process.env.CLAUDE_MODEL,
        max_tokens: process.env.CLAUDE_MAX_TOKENS ? parseInt(process.env.CLAUDE_MAX_TOKENS) : undefined,
        temperature: process.env.CLAUDE_TEMPERATURE ? parseFloat(process.env.CLAUDE_TEMPERATURE) : undefined,
        endpoint_url: process.env.CLAUDE_ENDPOINT_URL
      };
    }
    
    if (openaiKey) {
      return {
        provider: 'openai',
        api_key: openaiKey,
        model: process.env.OPENAI_MODEL,
        max_tokens: process.env.OPENAI_MAX_TOKENS ? parseInt(process.env.OPENAI_MAX_TOKENS) : undefined,
        temperature: process.env.OPENAI_TEMPERATURE ? parseFloat(process.env.OPENAI_TEMPERATURE) : undefined,
        endpoint_url: process.env.OPENAI_ENDPOINT_URL
      };
    }
    
    throw new ProviderConfigurationError(
      'No API keys found in environment variables (ANTHROPIC_API_KEY or OPENAI_API_KEY)',
      'NO_API_KEY'
    );
  }
}