# GAFIX-009: Implement Context Extractor

**Status**: Not Started
**Milestone**: 3 - Failure Analysis Engine
**Dependencies**: GAFIX-007, GAFIX-005

## Description

Extract relevant code context for failures

## Tasks

- Parse file paths and line numbers from errors
- Fetch relevant source files from repository
- Extract surrounding code context
- Identify related files (imports, tests)
- Create context bundle for AI analysis

## Acceptance Criteria

- File paths are correctly extracted
- Code context includes sufficient lines
- Related files are identified
- Context bundle is size-limited
- Works with different file types