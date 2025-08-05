import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { ErrorCode } from './types.js';
import { GafixError } from './errors.js';

export class FileSystemError extends GafixError {
  constructor(message: string, code: ErrorCode, context?: unknown) {
    super(message, code, context);
  }
}

export interface FileSystemInterface {
  readFile(filePath: string): Promise<string>;
  writeFile(filePath: string, content: string): Promise<void>;
  backupFile(filePath: string): Promise<string>;
  restoreFile(filePath: string, backupPath: string): Promise<void>;
  fileExists(filePath: string): Promise<boolean>;
  getFileStats(filePath: string): Promise<FileStats>;
  deleteFile(filePath: string): Promise<void>;
}

export interface FileStats {
  size: number;
  modified: Date;
  created: Date;
  isDirectory: boolean;
  isFile: boolean;
}

export interface FileSystemOptions {
  backup_directory: string;
  max_file_size_bytes: number;
  backup_retention_days: number;
  enable_backup_compression: boolean;
}

export class DefaultFileSystem implements FileSystemInterface {
  private readonly options: FileSystemOptions;

  constructor(options: Partial<FileSystemOptions> = {}) {
    this.options = {
      backup_directory: options.backup_directory ?? '.gafix-backups',
      max_file_size_bytes: options.max_file_size_bytes ?? 10 * 1024 * 1024, // 10MB
      backup_retention_days: options.backup_retention_days ?? 7,
      enable_backup_compression: options.enable_backup_compression ?? false
    };
  }

  async readFile(filePath: string): Promise<string> {
    try {
      const resolvedPath = path.resolve(filePath);
      
      const stats = await fs.stat(resolvedPath);
      if (stats.size > this.options.max_file_size_bytes) {
        throw new FileSystemError(
          `File too large: ${stats.size} bytes exceeds limit of ${this.options.max_file_size_bytes} bytes`,
          'FILE_READ_ERROR',
          { file_path: filePath, size: stats.size }
        );
      }

      const content = await fs.readFile(resolvedPath, 'utf-8');
      return content;
    } catch (error) {
      if (error instanceof FileSystemError) {
        throw error;
      }
      
      const message = error instanceof Error ? error.message : 'Unknown file read error';
      throw new FileSystemError(
        `Failed to read file ${filePath}: ${message}`,
        'FILE_READ_ERROR',
        { file_path: filePath, error }
      );
    }
  }

  async writeFile(filePath: string, content: string): Promise<void> {
    try {
      const resolvedPath = path.resolve(filePath);
      
      if (content.length > this.options.max_file_size_bytes) {
        throw new FileSystemError(
          `Content too large: ${content.length} bytes exceeds limit of ${this.options.max_file_size_bytes} bytes`,
          'FILE_WRITE_ERROR',
          { file_path: filePath, size: content.length }
        );
      }

      const directory = path.dirname(resolvedPath);
      await fs.mkdir(directory, { recursive: true });
      
      await fs.writeFile(resolvedPath, content, 'utf-8');
    } catch (error) {
      if (error instanceof FileSystemError) {
        throw error;
      }
      
      const message = error instanceof Error ? error.message : 'Unknown file write error';
      throw new FileSystemError(
        `Failed to write file ${filePath}: ${message}`,
        'FILE_WRITE_ERROR',
        { file_path: filePath, error }
      );
    }
  }

  async backupFile(filePath: string): Promise<string> {
    try {
      const resolvedPath = path.resolve(filePath);
      
      if (!(await this.fileExists(resolvedPath))) {
        throw new FileSystemError(
          `File does not exist: ${filePath}`,
          'FILE_READ_ERROR',
          { file_path: filePath }
        );
      }

      const content = await this.readFile(resolvedPath);
      const backupPath = await this.generateBackupPath(resolvedPath);
      
      const backupDir = path.dirname(backupPath);
      await fs.mkdir(backupDir, { recursive: true });
      
      await fs.writeFile(backupPath, content, 'utf-8');
      
      const metadataPath = backupPath + '.meta';
      const metadata = {
        original_path: resolvedPath,
        backup_created: new Date().toISOString(),
        file_size: content.length,
        checksum: this.calculateChecksum(content)
      };
      
      await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
      
      return backupPath;
    } catch (error) {
      if (error instanceof FileSystemError) {
        throw error;
      }
      
      const message = error instanceof Error ? error.message : 'Unknown backup error';
      throw new FileSystemError(
        `Failed to backup file ${filePath}: ${message}`,
        'FILE_WRITE_ERROR',
        { file_path: filePath, error }
      );
    }
  }

  async restoreFile(filePath: string, backupPath: string): Promise<void> {
    try {
      const resolvedBackupPath = path.resolve(backupPath);
      
      if (!(await this.fileExists(resolvedBackupPath))) {
        throw new FileSystemError(
          `Backup file does not exist: ${backupPath}`,
          'FILE_READ_ERROR',
          { backup_path: backupPath }
        );
      }

      const backupContent = await this.readFile(resolvedBackupPath);
      
      const metadataPath = resolvedBackupPath + '.meta';
      if (await this.fileExists(metadataPath)) {
        const metadataContent = await fs.readFile(metadataPath, 'utf-8');
        const metadata = JSON.parse(metadataContent);
        
        const currentChecksum = this.calculateChecksum(backupContent);
        if (metadata.checksum !== currentChecksum) {
          throw new FileSystemError(
            'Backup file integrity check failed',
            'FILE_READ_ERROR',
            { backup_path: backupPath, expected_checksum: metadata.checksum, actual_checksum: currentChecksum }
          );
        }
      }

      await this.writeFile(filePath, backupContent);
    } catch (error) {
      if (error instanceof FileSystemError) {
        throw error;
      }
      
      const message = error instanceof Error ? error.message : 'Unknown restore error';
      throw new FileSystemError(
        `Failed to restore file ${filePath} from backup ${backupPath}: ${message}`,
        'FILE_WRITE_ERROR',
        { file_path: filePath, backup_path: backupPath, error }
      );
    }
  }

  async fileExists(filePath: string): Promise<boolean> {
    try {
      const resolvedPath = path.resolve(filePath);
      await fs.access(resolvedPath, fs.constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  async getFileStats(filePath: string): Promise<FileStats> {
    try {
      const resolvedPath = path.resolve(filePath);
      const stats = await fs.stat(resolvedPath);
      
      return {
        size: stats.size,
        modified: stats.mtime,
        created: stats.birthtime,
        isDirectory: stats.isDirectory(),
        isFile: stats.isFile()
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown stat error';
      throw new FileSystemError(
        `Failed to get stats for file ${filePath}: ${message}`,
        'FILE_READ_ERROR',
        { file_path: filePath, error }
      );
    }
  }

  async deleteFile(filePath: string): Promise<void> {
    try {
      const resolvedPath = path.resolve(filePath);
      await fs.unlink(resolvedPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown delete error';
      throw new FileSystemError(
        `Failed to delete file ${filePath}: ${message}`,
        'FILE_WRITE_ERROR',
        { file_path: filePath, error }
      );
    }
  }

  async cleanupOldBackups(): Promise<void> {
    try {
      const backupDir = path.resolve(this.options.backup_directory);
      
      if (!(await this.fileExists(backupDir))) {
        return;
      }

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - this.options.backup_retention_days);

      const entries = await fs.readdir(backupDir, { withFileTypes: true });
      
      for (const entry of entries) {
        if (entry.isFile() && entry.name.endsWith('.meta')) {
          const metadataPath = path.join(backupDir, entry.name);
          const backupPath = metadataPath.replace('.meta', '');
          
          try {
            const metadataContent = await fs.readFile(metadataPath, 'utf-8');
            const metadata = JSON.parse(metadataContent);
            const backupDate = new Date(metadata.backup_created);
            
            if (backupDate < cutoffDate) {
              await this.deleteFile(backupPath);
              await this.deleteFile(metadataPath);
            }
          } catch (error) {
            continue;
          }
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown cleanup error';
      throw new FileSystemError(
        `Failed to cleanup old backups: ${message}`,
        'FILE_WRITE_ERROR',
        { backup_directory: this.options.backup_directory, error }
      );
    }
  }

  private async generateBackupPath(originalPath: string): Promise<string> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const hash = this.calculateChecksum(originalPath).substring(0, 8);
    const basename = path.basename(originalPath);
    const extension = path.extname(basename);
    const nameWithoutExt = path.basename(basename, extension);
    
    const backupFileName = `${nameWithoutExt}_${timestamp}_${hash}${extension}`;
    const backupPath = path.join(this.options.backup_directory, backupFileName);
    
    return path.resolve(backupPath);
  }

  private calculateChecksum(content: string): string {
    return crypto.createHash('sha256').update(content, 'utf-8').digest('hex');
  }
}

export class MockFileSystem implements FileSystemInterface {
  private files: Map<string, string> = new Map();
  private backups: Map<string, string> = new Map();

  async readFile(filePath: string): Promise<string> {
    const content = this.files.get(path.resolve(filePath));
    if (content === undefined) {
      throw new FileSystemError(
        `File not found: ${filePath}`,
        'FILE_READ_ERROR',
        { file_path: filePath }
      );
    }
    return content;
  }

  async writeFile(filePath: string, content: string): Promise<void> {
    this.files.set(path.resolve(filePath), content);
  }

  async backupFile(filePath: string): Promise<string> {
    const resolvedPath = path.resolve(filePath);
    const content = await this.readFile(resolvedPath);
    const backupPath = `${resolvedPath}.backup.${Date.now()}`;
    this.backups.set(backupPath, content);
    return backupPath;
  }

  async restoreFile(filePath: string, backupPath: string): Promise<void> {
    const content = this.backups.get(backupPath);
    if (content === undefined) {
      throw new FileSystemError(
        `Backup not found: ${backupPath}`,
        'FILE_READ_ERROR',
        { backup_path: backupPath }
      );
    }
    await this.writeFile(filePath, content);
  }

  async fileExists(filePath: string): Promise<boolean> {
    return this.files.has(path.resolve(filePath));
  }

  async getFileStats(filePath: string): Promise<FileStats> {
    const content = await this.readFile(filePath);
    const now = new Date();
    return {
      size: content.length,
      modified: now,
      created: now,
      isDirectory: false,
      isFile: true
    };
  }

  async deleteFile(filePath: string): Promise<void> {
    this.files.delete(path.resolve(filePath));
  }

  setFile(filePath: string, content: string): void {
    this.files.set(path.resolve(filePath), content);
  }

  getAllFiles(): Map<string, string> {
    return new Map(this.files);
  }

  clear(): void {
    this.files.clear();
    this.backups.clear();
  }
}