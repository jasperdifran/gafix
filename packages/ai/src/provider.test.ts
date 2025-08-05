import { describe, it, expect, beforeEach } from 'vitest';
import type { AIProviderConfig } from '@gafix/core';
import { ProviderSchema, BaseAIProvider, PromptTemplateSchema, TokenUsageSchema, CostEstimationSchema } from './provider.js';

describe('ProviderSchema', () => {
  it('should validate provider types', () => {
    expect(() => ProviderSchema.parse('claude')).not.toThrow();
    expect(() => ProviderSchema.parse('openai')).not.toThrow();
    expect(() => ProviderSchema.parse('custom')).not.toThrow();
    expect(() => ProviderSchema.parse('invalid')).toThrow();
  });
});

describe('PromptTemplateSchema', () => {
  it('should validate prompt template structure', () => {
    const validTemplate = {
      name: 'test_template',
      system_prompt: 'You are a helpful assistant',
      user_prompt_template: 'Hello {{name}}',
      variables: ['name'],
      description: 'Test template'
    };
    
    expect(() => PromptTemplateSchema.parse(validTemplate)).not.toThrow();
  });
  
  it('should require essential fields', () => {
    const invalidTemplate = {
      name: 'test',
      variables: []
    };
    
    expect(() => PromptTemplateSchema.parse(invalidTemplate)).toThrow();
  });
});

describe('TokenUsageSchema', () => {
  it('should validate token usage structure', () => {
    const validUsage = {
      input_tokens: 100,
      output_tokens: 50,
      total_tokens: 150
    };
    
    expect(() => TokenUsageSchema.parse(validUsage)).not.toThrow();
  });
});

describe('CostEstimationSchema', () => {
  it('should validate cost estimation structure', () => {
    const validCost = {
      input_cost_usd: 0.001,
      output_cost_usd: 0.002,
      total_cost_usd: 0.003,
      model: 'claude-3-5-sonnet',
      calculated_at: new Date().toISOString()
    };
    
    expect(() => CostEstimationSchema.parse(validCost)).not.toThrow();
  });
});

// Test implementation of BaseAIProvider
class TestAIProvider extends BaseAIProvider {
  readonly type = 'custom' as const;
  readonly model = {
    provider: 'custom' as const,
    model_name: 'test-model',
    capabilities: ['code_analysis' as const]
  };
  
  async analyzeFailure(): Promise<any> {
    return {
      content: 'test analysis',
      model_used: 'test-model',
      response_time_ms: 100,
      generated_at: new Date().toISOString()
    };
  }
  
  async generateFix(): Promise<any> {
    return {
      id: 'test-fix',
      failure_id: 'test-failure',
      fix_type: 'code_change' as const,
      file_path: 'test.ts',
      suggested_content: 'fixed code',
      explanation: 'test fix',
      confidence: 0.8,
      estimated_impact: 'low' as const,
      requires_human_review: false,
      generated_by: 'test',
      generated_at: new Date().toISOString()
    };
  }
  
  async validateConfiguration(): Promise<boolean> {
    return true;
  }
  
  async healthCheck(): Promise<boolean> {
    return true;
  }
  
  async countTokens(text: string): Promise<number> {
    return Math.ceil(text.length / 4);
  }
  
  estimateCost(inputTokens: number, outputTokens: number) {
    return {
      input_cost_usd: inputTokens * 0.000001,
      output_cost_usd: outputTokens * 0.000002,
      total_cost_usd: (inputTokens * 0.000001) + (outputTokens * 0.000002),
      model: 'test-model',
      calculated_at: new Date().toISOString()
    };
  }
}

describe('BaseAIProvider', () => {
  let provider: TestAIProvider;
  let config: AIProviderConfig;
  
  beforeEach(() => {
    config = {
      provider: 'custom',
      api_key: 'test-key'
    };
    provider = new TestAIProvider(config);
  });
  
  describe('renderTemplate', () => {
    it('should render template with variables', () => {
      const template = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}, your age is {{age}}',
        variables: ['name', 'age']
      };
      
      const variables = { name: 'John', age: '25' };
      const result = (provider as any).renderTemplate(template, variables);
      
      expect(result).toBe('Hello John, your age is 25');
    });
    
    it('should handle multiple occurrences of same variable', () => {
      const template = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}, {{name}} is a great name!',
        variables: ['name']
      };
      
      const variables = { name: 'Alice' };
      const result = (provider as any).renderTemplate(template, variables);
      
      expect(result).toBe('Hello Alice, Alice is a great name!');
    });
  });
  
  describe('validateTemplateVariables', () => {
    it('should pass validation when all variables are provided', () => {
      const template = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}',
        variables: ['name']
      };
      
      const variables = { name: 'John' };
      
      expect(() => (provider as any).validateTemplateVariables(template, variables)).not.toThrow();
    });
    
    it('should throw error when variables are missing', () => {
      const template = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}, age {{age}}',
        variables: ['name', 'age']
      };
      
      const variables = { name: 'John' };
      
      expect(() => (provider as any).validateTemplateVariables(template, variables))
        .toThrow('Missing template variables: age');
    });
  });
  
  describe('token counting and cost estimation', () => {
    it('should count tokens approximately', async () => {
      const text = 'This is a test message';
      const tokenCount = await provider.countTokens(text);
      
      expect(tokenCount).toBeGreaterThan(0);
      expect(tokenCount).toBe(Math.ceil(text.length / 4));
    });
    
    it('should estimate costs correctly', () => {
      const inputTokens = 1000;
      const outputTokens = 500;
      
      const cost = provider.estimateCost(inputTokens, outputTokens);
      
      expect(cost.input_cost_usd).toBe(0.001);
      expect(cost.output_cost_usd).toBe(0.001);
      expect(cost.total_cost_usd).toBe(0.002);
      expect(cost.model).toBe('test-model');
      expect(cost.calculated_at).toBeDefined();
    });
  });
});