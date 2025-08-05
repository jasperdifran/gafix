import { describe, it, expect, vi } from 'vitest';
import { main } from './cli.js';

describe('CLI', () => {
  it('should display version', () => {
    const consoleSpy = vi.spyOn(console, 'log');
    main();
    expect(consoleSpy).toHaveBeenCalledWith('GAFIX CLI v0.1.0');
    consoleSpy.mockRestore();
  });
});