import { z } from 'zod';
import type { 
  AIProvider, 
  AIProviderType, 
  AIModel, 
  AIResponse, 
  AIFixSuggestion, 
  FailureAnalysis,
  AIProviderConfig
} from '@gafix/core';

export const ProviderSchema = z.enum(['claude', 'openai', 'custom']);

export type Provider = z.infer<typeof ProviderSchema>;

export const PromptTemplateSchema = z.object({
  name: z.string(),
  system_prompt: z.string(),
  user_prompt_template: z.string(),
  variables: z.array(z.string()),
  description: z.string().optional()
});

export const TokenUsageSchema = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  total_tokens: z.number()
});

export const CostEstimationSchema = z.object({
  input_cost_usd: z.number(),
  output_cost_usd: z.number(),
  total_cost_usd: z.number(),
  model: z.string(),
  calculated_at: z.string().datetime()
});

export type PromptTemplate = z.infer<typeof PromptTemplateSchema>;
export type TokenUsage = z.infer<typeof TokenUsageSchema>;
export type CostEstimation = z.infer<typeof CostEstimationSchema>;

export abstract class BaseAIProvider implements AIProvider {
  abstract readonly type: AIProviderType;
  abstract readonly model: AIModel;
  
  protected config: AIProviderConfig;
  
  constructor(config: AIProviderConfig) {
    this.config = config;
  }
  
  abstract analyzeFailure(failure: FailureAnalysis): Promise<AIResponse>;
  abstract generateFix(failure: FailureAnalysis, context?: Record<string, unknown>): Promise<AIFixSuggestion>;
  abstract validateConfiguration(): Promise<boolean>;
  abstract healthCheck(): Promise<boolean>;
  
  // Extended methods for token counting and cost estimation
  abstract countTokens(text: string): Promise<number>;
  abstract estimateCost(inputTokens: number, outputTokens: number): CostEstimation;
  
  // Prompt template methods
  protected renderTemplate(template: PromptTemplate, variables: Record<string, string>): string {
    let rendered = template.user_prompt_template;
    
    for (const [key, value] of Object.entries(variables)) {
      const placeholder = `{{${key}}}`;
      rendered = rendered.replace(new RegExp(placeholder, 'g'), value);
    }
    
    return rendered;
  }
  
  protected validateTemplateVariables(template: PromptTemplate, variables: Record<string, string>): void {
    const missingVars = template.variables.filter(varName => !(varName in variables));
    if (missingVars.length > 0) {
      throw new Error(`Missing template variables: ${missingVars.join(', ')}`);
    }
  }
}