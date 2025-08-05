import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { AIProviderConfig } from '@gafix/core';
import { ProviderFactory, ProviderConfigurationError } from './provider-factory.js';

// Mock the ClaudeProvider
vi.mock('./claude-provider.js', () => ({
  ClaudeProvider: vi.fn().mockImplementation((config) => ({
    type: 'claude',
    model: { 
      provider: 'claude', 
      model_name: 'claude-3-5-sonnet',
      capabilities: ['code_analysis', 'code_generation', 'fix_suggestion', 'explanation']
    },
    config,
    validateConfiguration: vi.fn().mockResolvedValue(true),
    healthCheck: vi.fn().mockResolvedValue(true),
    analyzeFailure: vi.fn(),
    generateFix: vi.fn(),
    countTokens: vi.fn(),
    estimateCost: vi.fn()
  }) as any)
}));

describe('ProviderFactory', () => {
  describe('createProvider', () => {
    it('should create Claude provider with valid config', async () => {
      const config: AIProviderConfig = {
        provider: 'claude',
        api_key: 'test-api-key',
        model: 'claude-3-5-sonnet'
      };
      
      const provider = await ProviderFactory.createProvider(config);
      
      expect(provider).toBeDefined();
      expect(provider.type).toBe('claude');
    });
    
    it('should throw error for invalid config', async () => {
      const invalidConfig = {
        provider: 'claude',
        // missing api_key
      } as AIProviderConfig;
      
      await expect(ProviderFactory.createProvider(invalidConfig))
        .rejects.toThrow(ProviderConfigurationError);
    });
    
    it('should throw error for unsupported provider', async () => {
      const config: AIProviderConfig = {
        provider: 'unsupported' as any,
        api_key: 'test-key'
      };
      
      await expect(ProviderFactory.createProvider(config))
        .rejects.toThrow('Invalid provider configuration');
    });
    
    it('should throw error for OpenAI provider (not implemented)', async () => {
      const config: AIProviderConfig = {
        provider: 'openai',
        api_key: 'test-key'
      };
      
      await expect(ProviderFactory.createProvider(config))
        .rejects.toThrow('Unsupported provider');
    });
    
    it('should validate configuration after creation', async () => {
      const config: AIProviderConfig = {
        provider: 'claude',
        api_key: 'test-key'
      };
      
      // Mock the validateConfiguration to return false
      const { ClaudeProvider } = await import('./claude-provider.js');
      const mockValidateConfiguration = vi.fn().mockResolvedValue(false);
      
      vi.mocked(ClaudeProvider).mockImplementation((config) => ({
        type: 'claude',
        model: { 
          provider: 'claude', 
          model_name: 'claude-3-5-sonnet',
          capabilities: ['code_analysis', 'code_generation', 'fix_suggestion', 'explanation']
        },
        config,
        validateConfiguration: mockValidateConfiguration,
        healthCheck: vi.fn().mockResolvedValue(true),
        analyzeFailure: vi.fn(),
        generateFix: vi.fn(),
        countTokens: vi.fn(),
        estimateCost: vi.fn()
      }) as any);
      
      await expect(ProviderFactory.createProvider(config))
        .rejects.toThrow('Provider configuration validation failed');
    });
  });
  
  describe('getSupportedProviders', () => {
    it('should return list of supported providers', () => {
      const providers = ProviderFactory.getSupportedProviders();
      
      expect(providers).toContain('claude');
      expect(providers.length).toBeGreaterThan(0);
    });
  });
  
  describe('isProviderSupported', () => {
    it('should return true for supported providers', () => {
      expect(ProviderFactory.isProviderSupported('claude')).toBe(true);
    });
    
    it('should return false for unsupported providers', () => {
      expect(ProviderFactory.isProviderSupported('unsupported' as any)).toBe(false);
    });
  });
  
  describe('validateConfig', () => {
    it('should validate valid configuration', async () => {
      const config: AIProviderConfig = {
        provider: 'claude',
        api_key: 'test-key',
        model: 'claude-3-5-sonnet',
        max_tokens: 4096,
        temperature: 0.7
      };
      
      const result = await ProviderFactory.validateConfig(config);
      
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
    
    it('should identify validation errors', async () => {
      const config = {
        provider: 'claude',
        // missing api_key
        max_tokens: -1, // invalid value
        temperature: 2.0 // invalid value
      } as AIProviderConfig;
      
      const result = await ProviderFactory.validateConfig(config);
      
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
    
    it('should identify unsupported provider', async () => {
      const config: AIProviderConfig = {
        provider: 'unsupported' as any,
        api_key: 'test-key'
      };
      
      const result = await ProviderFactory.validateConfig(config);
      
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Unsupported provider: unsupported');
    });
  });
  
  describe('createConfigFromEnv', () => {
    const originalEnv = process.env;
    
    beforeEach(() => {
      vi.resetModules();
      process.env = { ...originalEnv };
    });
    
    afterEach(() => {
      process.env = originalEnv;
    });
    
    it('should create Claude config from environment', () => {
      process.env.ANTHROPIC_API_KEY = 'claude-api-key';
      process.env.CLAUDE_MODEL = 'claude-3-5-sonnet';
      process.env.CLAUDE_MAX_TOKENS = '4096';
      process.env.CLAUDE_TEMPERATURE = '0.7';
      
      const config = ProviderFactory.createConfigFromEnv();
      
      expect(config.provider).toBe('claude');
      expect(config.api_key).toBe('claude-api-key');
      expect(config.model).toBe('claude-3-5-sonnet');
      expect(config.max_tokens).toBe(4096);
      expect(config.temperature).toBe(0.7);
    });
    
    it('should create OpenAI config from environment', () => {
      process.env.OPENAI_API_KEY = 'openai-api-key';
      process.env.OPENAI_MODEL = 'gpt-4';
      
      const config = ProviderFactory.createConfigFromEnv();
      
      expect(config.provider).toBe('openai');
      expect(config.api_key).toBe('openai-api-key');
      expect(config.model).toBe('gpt-4');
    });
    
    it('should prioritize Claude over OpenAI when both are available', () => {
      process.env.ANTHROPIC_API_KEY = 'claude-key';
      process.env.OPENAI_API_KEY = 'openai-key';
      
      const config = ProviderFactory.createConfigFromEnv();
      
      expect(config.provider).toBe('claude');
      expect(config.api_key).toBe('claude-key');
    });
    
    it('should throw error when no API keys are found', () => {
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.OPENAI_API_KEY;
      
      expect(() => ProviderFactory.createConfigFromEnv())
        .toThrow('No API keys found in environment variables');
    });
  });
});

describe('ProviderConfigurationError', () => {
  it('should create error with code', () => {
    const error = new ProviderConfigurationError('Test message', 'TEST_CODE');
    
    expect(error.message).toBe('Test message');
    expect(error.code).toBe('TEST_CODE');
    expect(error.name).toBe('ProviderConfigurationError');
  });
});