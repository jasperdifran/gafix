# GAFIX Development Principles

This document outlines the core principles and practices for developing GAFIX. All contributors and AI agents should follow these guidelines.

## Core Principles

### 1. Minimalism First

- **Remove before adding**: Every line of code must justify its existence
- **No comments**: Code should be self-documenting through clear naming and structure
- **No redundancy**: DRY principle applied rigorously
- **No premature abstractions**: Build only what's needed now

### 2. Test Everything

- **Run tests after every change**: `yarn test` must pass before committing
- **Run build after every change**: `yarn build` must succeed
- **Test-driven development**: Write tests alongside or before implementation
- **No untested code paths**: 90%+ coverage is mandatory

### 3. Type Safety is Non-Negotiable

- **Strict TypeScript**: `strict: true` in tsconfig
- **No `any` types**: Every value must have a proper type
- **Runtime validation**: Use Zod for API responses and external data
- **Exhaustive type checking**: Use discriminated unions and exhaustiveness checks
- **Validate at boundaries**: All external inputs must be validated

Example:

```typescript
const WorkflowRunSchema = z.object({
  id: z.number(),
  status: z.enum(['completed', 'failure', 'cancelled']),
  conclusion: z.enum(['success', 'failure', 'cancelled', 'skipped']),
  created_at: z.string().datetime(),
  html_url: z.string().url()
});

type WorkflowRun = z.infer<typeof WorkflowRunSchema>;
```

### 4. Security by Design

- **Never log secrets**: API keys, tokens, or sensitive data
- **Validate webhook signatures**: Always verify GitHub webhook authenticity
- **Principle of least privilege**: Request minimum necessary permissions
- **Sanitize generated code**: Prevent injection attacks in fixes
- **Audit dependencies**: Regular security scans of npm packages

### 5. Leverage AI Appropriately

- **GAFIX is an orchestrator**: Not a code generator
- **Offload intelligence**: Use Claude Code, Codex, or similar for analysis
- **Keep it simple**: GAFIX handles coordination, not complex logic
- **Provider agnostic**: Support multiple AI providers through interfaces

## Development Workflow

### Before Starting Any Task

1. Read the ticket completely
2. Understand dependencies
3. Review existing code patterns

### While Coding

1. Write minimal code to solve the problem
2. Run `yarn build` frequently
3. Run `yarn test` after each logical change
4. Refactor to remove any redundancy

### Before Completing

1. Ensure all tests pass
2. Verify build succeeds
3. Check type coverage
4. Review for security issues
5. Remove any unnecessary code

## Architectural Decisions

### Critical Evaluation Required

Before making architectural decisions, evaluate:

1. **Necessity**: Is this truly needed or nice-to-have?
2. **Complexity**: Does it add essential or accidental complexity?
3. **Maintenance**: What's the long-term cost?
4. **Alternatives**: Have simpler options been explored?
5. **Alignment**: Does it support GAFIX being a thin orchestration layer?

### Decision Documentation

Major decisions should be documented in `docs/decisions/` with:

- Problem statement
- Options considered
- Chosen solution
- Trade-offs accepted

## Commands to Run

After every code change:

```bash
yarn build
yarn test
yarn lint
yarn typecheck
```

Before marking a ticket complete:

```bash
yarn test:coverage
yarn audit
```

## Type Validation Patterns

### API Response Validation

```typescript
async function fetchWorkflowRun(id: number): Promise<WorkflowRun> {
  const response = await githubClient.get(`/runs/${id}`);
  return WorkflowRunSchema.parse(response.data);
}
```

### Configuration Validation

```typescript
const ConfigSchema = z.object({
  github: z.object({
    appId: z.number(),
    privateKey: z.string(),
    webhookSecret: z.string()
  }),
  ai: z.object({
    provider: z.enum(['claude', 'openai', 'custom']),
    apiKey: z.string()
  })
});
```

### Error Handling

```typescript
class GafixError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
  }
}

enum ErrorCode {
  WEBHOOK_VALIDATION_FAILED = 'WEBHOOK_VALIDATION_FAILED',
  API_RATE_LIMITED = 'API_RATE_LIMITED',
  FIX_GENERATION_FAILED = 'FIX_GENERATION_FAILED'
}
```

## Remember

GAFIX is not trying to be smart - it's trying to be a reliable coordinator between GitHub and AI providers. Keep it simple, secure, and thoroughly tested.
