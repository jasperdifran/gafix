# Multi-stage Dockerfile for GAFIX
# Build stage
FROM node:18-alpine AS builder

# Install dependencies needed for building (if native dependencies exist)
# RUN apk add --no-cache python3 make g++

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json yarn.lock ./
COPY .yarnrc.yml ./
COPY tsconfig.base.json tsconfig.json turbo.json ./

# Copy workspace package files
COPY packages/core/package.json packages/core/
COPY packages/ai/package.json packages/ai/
COPY packages/github/package.json packages/github/
COPY packages/cli/package.json packages/cli/
COPY apps/function/package.json apps/function/

# Install dependencies
RUN yarn install --frozen-lockfile

# Copy source code
COPY packages/ packages/
COPY apps/ apps/

# Build all packages
RUN yarn build

# Production stage
FROM node:18-alpine AS runtime

# Set working directory
WORKDIR /app

# Copy package files for production dependencies
COPY package.json yarn.lock ./
COPY .yarnrc.yml ./

# Copy workspace package files
COPY packages/core/package.json packages/core/
COPY packages/ai/package.json packages/ai/
COPY packages/github/package.json packages/github/
COPY packages/cli/package.json packages/cli/
COPY apps/function/package.json apps/function/

# Install only production dependencies
RUN yarn install --frozen-lockfile --production

# Copy built application
COPY --from=builder /app/packages/*/dist packages/*/dist
COPY --from=builder /app/apps/*/dist apps/*/dist

# Create non-root user
RUN addgroup -g 1001 -S gafix && \
    adduser -S gafix -u 1001

# Change ownership and switch to non-root user
RUN chown -R gafix:gafix /app
USER gafix

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD node --version || exit 1

# Default command
CMD ["node", "apps/function/dist/index.js"]