# GAFIX - GitHub Actions Fix Bot

> Automatically debug and fix failing GitHub Actions workflows with AI-powered pull requests

## Overview

GAFIX is an intelligent bot that monitors your GitHub Actions workflows for failures, analyzes the root cause, and automatically creates pull requests with fixes. It's designed to reduce the time developers spend debugging CI/CD pipeline failures by automating the most common fixes.

## Key Features

- 🔍 **Automatic Failure Detection**: Monitors scheduled GitHub Actions for failures
- 🧠 **AI-Powered Analysis**: Uses Claude Code (or other AI providers) to understand failure context
- 🔧 **Automated Fix Generation**: Creates code fixes for common issues like test failures, syntax errors, and dependency problems
- 🚀 **One-Click Deployment**: Deploy to DigitalOcean Functions with a single command
- 📝 **Detailed PR Descriptions**: Creates informative pull requests with failure analysis and fix explanations
- 🔌 **Extensible Architecture**: Support for multiple AI providers and customizable fix strategies

## Quick Start

```bash
# Clone and install dependencies
git clone https://github.com/your-org/gafix
cd gafix
yarn install

# Build all packages
yarn build

# Run tests
yarn test

# Install CLI globally (from packages/cli)
yarn workspace @gafix/cli pack
yarn global add ./packages/cli/@gafix-cli-v0.1.0.tgz

# Deploy to DigitalOcean (interactive setup)
gafix deploy

# Configure for your repository
gafix configure --repo owner/repository
```

## How It Works

1. **Webhook Reception**: GAFIX receives GitHub webhook when a workflow fails
2. **Log Analysis**: Downloads and parses workflow logs to identify failure patterns
3. **Context Extraction**: Gathers relevant code context around the failure
4. **Fix Generation**: Uses AI to generate appropriate code fixes
5. **Validation**: Tests the fix locally to ensure it resolves the issue
6. **PR Creation**: Opens a pull request with the fix and detailed explanation

## Project Status

🚧 **Under Development** - See [DEPENDENCY_GRAPH.md](./DEPENDENCY_GRAPH.md) for implementation roadmap

## Architecture

Built as a TypeScript monorepo using:
- **Turborepo** for monorepo management
- **Yarn 4.x** with node-modules linker
- **TypeScript** with strict mode
- **Vitest** for testing
- **ESLint & Prettier** for code quality
- **DigitalOcean Functions** for serverless deployment

### Package Structure

- `packages/core` - Core types, errors, and utilities
- `packages/github` - GitHub API integration and webhook handling
- `packages/ai` - AI provider integrations (Claude, OpenAI, etc.)
- `packages/cli` - Command-line interface for deployment and configuration
- `apps/function` - DigitalOcean Functions application

### Development Commands

```bash
yarn build        # Build all packages
yarn test         # Run all tests
yarn lint         # Run ESLint
yarn typecheck    # Run TypeScript checks
yarn format       # Format with Prettier
```

## Contributing

This project is designed to be community-friendly. See [tickets/](./tickets/) directory for current work items.

## License

MIT
