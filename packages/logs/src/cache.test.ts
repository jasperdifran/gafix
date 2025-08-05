import { describe, it, expect, beforeEach } from 'vitest';
import { LogCache, LogCacheError } from './cache.js';
import type { LogCacheEntry } from '@gafix/core';

describe('LogCache', () => {
  let cache: LogCache;
  
  beforeEach(() => {
    cache = new LogCache({
      maxSizeMB: 10,
      maxEntries: 5,
      defaultTtlMs: 60000 // 1 minute for testing
    });
  });

  const createCacheEntry = (workflowRunId: number, sizeBytes = 1024): LogCacheEntry => {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60000);
    
    return {
      workflow_run_id: workflowRunId,
      cache_key: `workflow_run_${workflowRunId}`,
      raw_logs: 'test logs'.repeat(sizeBytes / 10),
      file_size: sizeBytes,
      created_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
      access_count: 0
    };
  };

  describe('basic operations', () => {
    it('should store and retrieve entries', () => {
      const entry = createCacheEntry(123);
      cache.set(entry);
      
      const retrieved = cache.get(123);
      expect(retrieved).toBeDefined();
      expect(retrieved?.workflow_run_id).toBe(123);
      expect(retrieved?.access_count).toBe(1); // Should increment on access
    });

    it('should return undefined for non-existent entries', () => {
      const retrieved = cache.get(999);
      expect(retrieved).toBeUndefined();
    });

    it('should check existence correctly', () => {
      const entry = createCacheEntry(123);
      cache.set(entry);
      
      expect(cache.has(123)).toBe(true);
      expect(cache.has(999)).toBe(false);
    });

    it('should delete entries', () => {
      const entry = createCacheEntry(123);
      cache.set(entry);
      
      expect(cache.has(123)).toBe(true);
      expect(cache.delete(123)).toBe(true);
      expect(cache.has(123)).toBe(false);
      expect(cache.delete(123)).toBe(false); // Already deleted
    });

    it('should clear all entries', () => {
      cache.set(createCacheEntry(123));
      cache.set(createCacheEntry(456));
      
      expect(cache.size()).toBe(2);
      cache.clear();
      expect(cache.size()).toBe(0);
    });
  });

  describe('expiration', () => {
    it('should not return expired entries', () => {
      const expiredEntry = createCacheEntry(123);
      expiredEntry.expires_at = new Date(Date.now() - 1000).toISOString(); // Expired 1 second ago
      
      cache.set(expiredEntry);
      expect(cache.get(123)).toBeUndefined();
      expect(cache.has(123)).toBe(false);
    });

    it('should clean up expired entries automatically', () => {
      const expiredEntry = createCacheEntry(123);
      expiredEntry.expires_at = new Date(Date.now() - 1000).toISOString();
      
      cache.set(expiredEntry);
      expect(cache.size()).toBe(1);
      
      cache.get(123); // This should trigger cleanup
      expect(cache.size()).toBe(0);
    });
  });

  describe('size management', () => {
    it('should track total size correctly', () => {
      cache.set(createCacheEntry(123, 1024)); // 1KB
      cache.set(createCacheEntry(456, 2048)); // 2KB
      
      const sizeMB = cache.getTotalSizeMB();
      expect(sizeMB).toBeCloseTo(3 / 1024, 3); // ~3KB in MB
    });

    it('should evict entries when size limit exceeded', () => {
      // Create entries that exceed the 10MB limit
      const largeEntry1 = createCacheEntry(123, 6 * 1024 * 1024); // 6MB
      const largeEntry2 = createCacheEntry(456, 6 * 1024 * 1024); // 6MB
      
      cache.set(largeEntry1);
      expect(cache.has(123)).toBe(true);
      
      cache.set(largeEntry2); // This should evict the first entry
      expect(cache.has(123)).toBe(false);
      expect(cache.has(456)).toBe(true);
    });

    it('should evict entries when max entries exceeded', () => {
      // Add entries up to the limit
      for (let i = 1; i <= 5; i++) {
        cache.set(createCacheEntry(i));
      }
      expect(cache.size()).toBe(5);
      
      // Adding one more should evict the oldest
      cache.set(createCacheEntry(6));
      expect(cache.size()).toBe(5);
      expect(cache.has(1)).toBe(false); // First entry should be evicted
      expect(cache.has(6)).toBe(true);  // New entry should be present
    });
  });

  describe('access tracking', () => {
    it('should update access order on get', () => {
      cache.set(createCacheEntry(123));
      cache.set(createCacheEntry(456));
      
      // Access first entry to make it most recently used
      cache.get(123);
      
      // Add entries to trigger eviction
      for (let i = 1; i <= 4; i++) {
        cache.set(createCacheEntry(1000 + i));
      }
      
      // Entry 456 should be evicted first (least recently used)
      // Entry 123 should still be present
      expect(cache.has(456)).toBe(false);
      expect(cache.has(123)).toBe(true);
    });

    it('should increment access count', () => {
      const entry = createCacheEntry(123);
      cache.set(entry);
      
      expect(cache.get(123)?.access_count).toBe(1);
      expect(cache.get(123)?.access_count).toBe(2);
      expect(cache.get(123)?.access_count).toBe(3);
    });
  });

  describe('statistics', () => {
    it('should provide accurate statistics', () => {
      cache.set(createCacheEntry(123, 1024));
      cache.set(createCacheEntry(456, 2048));
      
      // Access one entry multiple times
      cache.get(123);
      cache.get(123);
      cache.get(456);
      
      const stats = cache.getStats();
      expect(stats.total_entries).toBe(2);
      expect(stats.total_size_mb).toBeCloseTo(3 / 1024, 3);
      expect(stats.expired_entries).toBe(0);
      expect(stats.average_access_count).toBe(1.5); // (2 + 1) / 2
      expect(stats.oldest_entry).toBeDefined();
      expect(stats.newest_entry).toBeDefined();
      expect(stats.checked_at).toBeDefined();
    });
  });

  describe('error handling', () => {
    it('should throw error for invalid cache entries', () => {
      const invalidEntry = { invalid: 'entry' } as any;
      
      expect(() => cache.set(invalidEntry)).toThrow(LogCacheError);
      expect(() => cache.set(invalidEntry)).toThrow('Invalid cache entry format');
    });
  });
});