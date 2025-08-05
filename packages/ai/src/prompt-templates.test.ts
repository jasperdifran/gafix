import { describe, it, expect, beforeEach } from 'vitest';
import { PromptTemplateManager, PromptTemplateRegistry, promptTemplateManager } from './prompt-templates.js';
import type { PromptTemplate } from './provider.js';

describe('PromptTemplateRegistry', () => {
  it('should contain predefined templates', () => {
    expect(PromptTemplateRegistry.FAILURE_ANALYSIS).toBeDefined();
    expect(PromptTemplateRegistry.FIX_GENERATION).toBeDefined();
    expect(PromptTemplateRegistry.CODE_REVIEW).toBeDefined();
    expect(PromptTemplateRegistry.SECURITY_ANALYSIS).toBeDefined();
    expect(PromptTemplateRegistry.TEST_GENERATION).toBeDefined();
  });
  
  it('should have valid template structure', () => {
    Object.values(PromptTemplateRegistry).forEach(template => {
      expect(template.name).toBeDefined();
      expect(template.system_prompt).toBeDefined();
      expect(template.user_prompt_template).toBeDefined();
      expect(Array.isArray(template.variables)).toBe(true);
    });
  });
});

describe('PromptTemplateManager', () => {
  let manager: PromptTemplateManager;
  
  beforeEach(() => {
    manager = new PromptTemplateManager();
  });
  
  describe('getTemplate', () => {
    it('should return existing template', () => {
      const template = manager.getTemplate('failure_analysis');
      
      expect(template).toBeDefined();
      expect(template?.name).toBe('failure_analysis');
    });
    
    it('should return undefined for non-existent template', () => {
      const template = manager.getTemplate('non_existent');
      
      expect(template).toBeUndefined();
    });
  });
  
  describe('registerTemplate', () => {
    it('should register new template', () => {
      const customTemplate: PromptTemplate = {
        name: 'custom_test',
        system_prompt: 'You are a test assistant',
        user_prompt_template: 'Test {{input}}',
        variables: ['input'],
        description: 'Custom test template'
      };
      
      manager.registerTemplate(customTemplate);
      
      const retrieved = manager.getTemplate('custom_test');
      expect(retrieved).toEqual(customTemplate);
    });
    
    it('should overwrite existing template', () => {
      const newTemplate: PromptTemplate = {
        name: 'failure_analysis',
        system_prompt: 'New system prompt',
        user_prompt_template: 'New template {{var}}',
        variables: ['var']
      };
      
      manager.registerTemplate(newTemplate);
      
      const retrieved = manager.getTemplate('failure_analysis');
      expect(retrieved?.system_prompt).toBe('New system prompt');
    });
  });
  
  describe('listTemplates', () => {
    it('should return all templates', () => {
      const templates = manager.listTemplates();
      
      expect(templates.length).toBeGreaterThan(0);
      expect(templates.some(t => t.name === 'failure_analysis')).toBe(true);
    });
  });
  
  describe('validateTemplate', () => {
    it('should validate correct template', () => {
      const validTemplate: PromptTemplate = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}',
        variables: ['name']
      };
      
      const result = manager.validateTemplate(validTemplate);
      
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
    
    it('should detect missing required fields', () => {
      const invalidTemplate = {
        name: 'test',
        system_prompt: '',
        user_prompt_template: '',
        variables: []
      } as PromptTemplate;
      
      const result = manager.validateTemplate(invalidTemplate);
      
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
    
    it('should detect undeclared placeholders', () => {
      const template: PromptTemplate = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}} and {{age}}',
        variables: ['name'] // missing 'age'
      };
      
      const result = manager.validateTemplate(template);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Undeclared placeholders: age'))).toBe(true);
    });
    
    it('should detect unused variables', () => {
      const template: PromptTemplate = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}',
        variables: ['name', 'unused_var']
      };
      
      const result = manager.validateTemplate(template);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Unused variables: unused_var'))).toBe(true);
    });
  });
  
  describe('renderTemplate', () => {
    it('should render template with variables', () => {
      const template: PromptTemplate = {
        name: 'test',
        system_prompt: 'You are helpful',
        user_prompt_template: 'Hello {{name}}, you are {{age}} years old',
        variables: ['name', 'age']
      };
      
      manager.registerTemplate(template);
      
      const result = manager.renderTemplate('test', { name: 'John', age: '25' });
      
      expect(result).toBeDefined();
      expect(result?.system).toBe('You are helpful');
      expect(result?.user).toBe('Hello John, you are 25 years old');
    });
    
    it('should return null for non-existent template', () => {
      const result = manager.renderTemplate('non_existent', {});
      
      expect(result).toBeNull();
    });
    
    it('should throw error for missing variables', () => {
      const template: PromptTemplate = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}',
        variables: ['name']
      };
      
      manager.registerTemplate(template);
      
      expect(() => manager.renderTemplate('test', {}))
        .toThrow('Missing template variables: name');
    });
    
    it('should handle conditional blocks', () => {
      const template: PromptTemplate = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: 'Hello {{name}}{{#age}} (age: {{age}}){{/age}}',
        variables: ['name', 'age']
      };
      
      manager.registerTemplate(template);
      
      // With age
      const withAge = manager.renderTemplate('test', { name: 'John', age: '25' });
      expect(withAge?.user).toBe('Hello John (age: 25)');
      
      // Without age (empty string)
      const withoutAge = manager.renderTemplate('test', { name: 'John', age: '' });
      expect(withoutAge?.user).toBe('Hello John');
    });
    
    it('should handle multiple occurrences of same variable', () => {
      const template: PromptTemplate = {
        name: 'test',
        system_prompt: 'System',
        user_prompt_template: '{{name}} says hello. {{name}} is friendly.',
        variables: ['name']
      };
      
      manager.registerTemplate(template);
      
      const result = manager.renderTemplate('test', { name: 'Alice' });
      
      expect(result?.user).toBe('Alice says hello. Alice is friendly.');
    });
  });
  
  describe('extractPlaceholders', () => {
    it('should extract placeholders from template', () => {
      const template = 'Hello {{name}}, you are {{age}} years old. {{name}} is great!';
      const placeholders = (manager as any).extractPlaceholders(template);
      
      expect(placeholders).toEqual(['name', 'age']);
    });
    
    it('should handle templates without placeholders', () => {
      const template = 'Hello world, no placeholders here';
      const placeholders = (manager as any).extractPlaceholders(template);
      
      expect(placeholders).toEqual([]);
    });
  });
  
  describe('processConditionalBlocks', () => {
    it('should include block when variable has value', () => {
      const template = 'Hello{{#name}} {{name}}{{/name}}!';
      const variables = { name: 'John' };
      
      const result = (manager as any).processConditionalBlocks(template, variables);
      
      expect(result).toBe('Hello John!');
    });
    
    it('should exclude block when variable is empty', () => {
      const template = 'Hello{{#name}} {{name}}{{/name}}!';
      const variables = { name: '' };
      
      const result = (manager as any).processConditionalBlocks(template, variables);
      
      expect(result).toBe('Hello!');
    });
    
    it('should exclude block when variable is undefined', () => {
      const template = 'Hello{{#name}} {{name}}{{/name}}!';
      const variables = {};
      
      const result = (manager as any).processConditionalBlocks(template, variables);
      
      expect(result).toBe('Hello!');
    });
    
    it('should handle multiple conditional blocks', () => {
      const template = 'Hello{{#name}} {{name}}{{/name}}{{#age}} ({{age}}){{/age}}!';
      const variables = { name: 'John', age: '' };
      
      const result = (manager as any).processConditionalBlocks(template, variables);
      
      expect(result).toBe('Hello John!');
    });
  });
});

describe('promptTemplateManager singleton', () => {
  it('should be pre-loaded with default templates', () => {
    const template = promptTemplateManager.getTemplate('failure_analysis');
    
    expect(template).toBeDefined();
    expect(template?.name).toBe('failure_analysis');
  });
  
  it('should have all registry templates loaded', () => {
    const templates = promptTemplateManager.listTemplates();
    const registryKeys = Object.keys(PromptTemplateRegistry);
    
    expect(templates.length).toBe(registryKeys.length);
  });
});