import { LogCacheEntry, LogCacheEntrySchema, ErrorCode } from '@gafix/core';

export class LogCacheError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'LogCacheError';
  }
}

export interface LogCacheOptions {
  maxSizeMB?: number;
  maxEntries?: number;
  defaultTtlMs?: number;
}

export class LogCache {
  private cache = new Map<string, LogCacheEntry>();
  private accessOrder: string[] = [];
  private readonly maxSizeMB: number;
  private readonly maxEntries: number;

  constructor(options: LogCacheOptions = {}) {
    this.maxSizeMB = options.maxSizeMB ?? 100;
    this.maxEntries = options.maxEntries ?? 50;
  }

  get(workflowRunId: number): LogCacheEntry | undefined {
    const key = this.generateKey(workflowRunId);
    const entry = this.cache.get(key);
    
    if (!entry) {
      return undefined;
    }

    if (this.isExpired(entry)) {
      this.cache.delete(key);
      this.removeFromAccessOrder(key);
      return undefined;
    }

    this.updateAccessOrder(key);
    entry.access_count++;
    
    return entry;
  }

  set(entry: LogCacheEntry): void {
    const key = this.generateKey(entry.workflow_run_id);
    
    try {
      LogCacheEntrySchema.parse(entry);
    } catch (error) {
      throw new LogCacheError(
        'Invalid cache entry format',
        'LOG_CACHE_ERROR',
        error
      );
    }

    this.evictIfNecessary(entry.file_size);
    
    this.cache.set(key, entry);
    this.updateAccessOrder(key);
  }

  has(workflowRunId: number): boolean {
    const key = this.generateKey(workflowRunId);
    const entry = this.cache.get(key);
    
    if (!entry) {
      return false;
    }

    if (this.isExpired(entry)) {
      this.cache.delete(key);
      this.removeFromAccessOrder(key);
      return false;
    }

    return true;
  }

  delete(workflowRunId: number): boolean {
    const key = this.generateKey(workflowRunId);
    const deleted = this.cache.delete(key);
    
    if (deleted) {
      this.removeFromAccessOrder(key);
    }
    
    return deleted;
  }

  clear(): void {
    this.cache.clear();
    this.accessOrder = [];
  }

  size(): number {
    return this.cache.size;
  }

  getTotalSizeMB(): number {
    let totalSize = 0;
    for (const entry of this.cache.values()) {
      totalSize += entry.file_size;
    }
    return totalSize / (1024 * 1024);
  }

  getStats() {
    const now = new Date().toISOString();
    const entries = Array.from(this.cache.values());
    
    return {
      total_entries: entries.length,
      total_size_mb: this.getTotalSizeMB(),
      expired_entries: entries.filter(entry => this.isExpired(entry)).length,
      average_access_count: entries.reduce((sum, entry) => sum + entry.access_count, 0) / entries.length || 0,
      oldest_entry: entries.length > 0 ? entries[0]?.created_at || null : null,
      newest_entry: entries.length > 0 ? entries[entries.length - 1]?.created_at || null : null,
      checked_at: now
    };
  }

  private generateKey(workflowRunId: number): string {
    return `workflow_run_${workflowRunId}`;
  }

  private isExpired(entry: LogCacheEntry): boolean {
    return new Date(entry.expires_at) < new Date();
  }

  private updateAccessOrder(key: string): void {
    this.removeFromAccessOrder(key);
    this.accessOrder.push(key);
  }

  private removeFromAccessOrder(key: string): void {
    const index = this.accessOrder.indexOf(key);
    if (index > -1) {
      this.accessOrder.splice(index, 1);
    }
  }

  private evictIfNecessary(newEntrySizeBytes: number): void {
    const newEntrySizeMB = newEntrySizeBytes / (1024 * 1024);
    
    while (
      (this.cache.size >= this.maxEntries) ||
      (this.getTotalSizeMB() + newEntrySizeMB > this.maxSizeMB)
    ) {
      if (this.accessOrder.length === 0) {
        break;
      }
      
      const oldestKey = this.accessOrder[0];
      if (oldestKey) {
        this.cache.delete(oldestKey);
        this.removeFromAccessOrder(oldestKey);
      }
    }
  }
}