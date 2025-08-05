import {
  FailureAnalysis,
  FailureLocation,
  CodeContext,
  RelatedFile,
  ContextBundle,
  ContextExtractionOptions,
  ContextExtractionOptionsSchema,
  ErrorCode
} from '@gafix/core';
import { GitHubClient, FileContent } from '@gafix/github';

export class ContextExtractorError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'ContextExtractorError';
  }
}

interface RepositoryInfo {
  owner: string;
  name: string;
  ref: string;
}

export class ContextExtractor {
  private readonly githubClient: GitHubClient;

  constructor(githubClient: GitHubClient) {
    this.githubClient = githubClient;
  }

  static parseFilePathsFromError(errorMessage: string, stackTrace?: string): string[] {
    const filePaths: Set<string> = new Set();
    
    const patterns = [
      // Common error patterns with file paths
      /ERROR in ([^:\s]+):(\d+):(\d+)/gi,
      /at ([^:\s]+):(\d+):(\d+)/gi,
      /^\s*at\s+.*\(([^:\s]+):(\d+):(\d+)\)/gmi,
      // Module not found patterns
      /Module not found:\s*Error:\s*Can't resolve '([^']+)'/gi,
      /Cannot find module '([^']+)'/gi,
      // TypeScript error patterns
      /([^:\s]+)\((\d+),(\d+)\):\s*error/gi,
      // Jest/test error patterns
      /FAIL\s+([^\s]+\.test\.(tsx|jsx|ts|js))/gi,
      /FAIL\s+([^\s]+\.spec\.(tsx|jsx|ts|js))/gi,
      // Generic file path patterns - more specific
      /([a-zA-Z][\w\/.-]*\/[a-zA-Z][\w\/.-]*\.[a-zA-Z0-9]+)/gi,
      // Relative path patterns  
      /(\.\/[a-zA-Z][\w\/.-]*\.[a-zA-Z0-9]+)/gi,
      /(\.\.\/[a-zA-Z][\w\/.-]*\.[a-zA-Z0-9]+)/gi,
      // Absolute path patterns starting with /project/
      /\/project\/([a-zA-Z][\w\/.-]*\.[a-zA-Z0-9]+)/gi
    ];

    const sources = [errorMessage];
    if (stackTrace) {
      sources.push(stackTrace);
    }

    for (const source of sources) {
      for (const pattern of patterns) {
        let match;
        while ((match = pattern.exec(source)) !== null) {
          let filePath = match[1];
          
          // Handle special case of absolute paths from /project/
          if (pattern.source.includes('/project/') && match.length > 1) {
            filePath = match[1]; // Already stripped of /project/ prefix by capture group
          }
          
          // Clean up the file path
          if (filePath) {
            // Remove common prefixes that aren't part of the actual path
            filePath = filePath.replace(/^(webpack|babel)-loader!/, '');
            filePath = filePath.replace(/\?.*$/, ''); // Remove query parameters
            filePath = filePath.replace(/^\/+/, ''); // Remove leading slashes
            
            // Only include paths that look like valid file paths
            if (this.isValidFilePath(filePath)) {
              filePaths.add(filePath);
            }
          }
        }
      }
    }

    return Array.from(filePaths);
  }

  private static isValidFilePath(path: string): boolean {
    // Handle relative imports without extensions (common in Node.js/TS)
    if (path.startsWith('./') || path.startsWith('../')) {
      // These might be valid even without extensions
      if (path.length < 3 || path.length > 500) return false;
      if (/[<>"|*?]/.test(path)) return false;
      if (/^https?:\/\//.test(path)) return false;
      return true;
    }
    
    // Must have a file extension for absolute paths
    if (!/\.\w+$/.test(path)) return false;
    
    // Must not be too short or too long
    if (path.length < 3 || path.length > 500) return false;
    
    // Must not contain invalid characters for file paths
    if (/[<>"|*?]/.test(path)) return false;
    
    // Must not be a URL
    if (/^https?:\/\//.test(path)) return false;
    
    // Should have reasonable file extensions
    const validExtensions = [
      'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'yaml', 'yml', 'md', 'mdx',
      'py', 'go', 'rs', 'java', 'kt', 'c', 'cpp', 'cc', 'cxx', 'h', 'hpp', 'hxx',
      'cs', 'php', 'rb', 'swift', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'sql',
      'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'xml',
      'toml', 'ini', 'cfg', 'conf'
    ];
    const extension = path.split('.').pop()?.toLowerCase();
    
    return validExtensions.includes(extension || '');
  }

  async extractContext(
    failure: FailureAnalysis,
    repository: RepositoryInfo,
    options: Partial<ContextExtractionOptions> = {}
  ): Promise<ContextBundle> {
    const validatedOptions = ContextExtractionOptionsSchema.parse(options);
    
    // Try to extract context even if failure has no explicit location
    // by parsing file paths from error messages
    let targetLocation = failure.location;
    
    if (!targetLocation?.file_path || targetLocation.file_path.trim() === '') {
      const parsedPaths = ContextExtractor.parseFilePathsFromError(
        failure.error_message || failure.description, 
        failure.stack_trace
      );
      
      if (parsedPaths.length > 0) {
        targetLocation = {
          file_path: parsedPaths[0]!,
          line_number: this.extractLineNumberFromError(failure.error_message || failure.description) || 1
        };
      } else {
        throw new ContextExtractorError(
          'Cannot extract context: failure has no file path and none could be parsed from error message',
          'ANALYSIS_FAILED',
          { failure_id: failure.id }
        );
      }
    }

    if (!targetLocation) {
      throw new ContextExtractorError(
        'Cannot extract context: no target location available',
        'ANALYSIS_FAILED',
        { failure_id: failure.id }
      );
    }

    const primaryContext = await this.extractPrimaryContext(
      targetLocation,
      repository,
      validatedOptions
    );

    const relatedFiles = validatedOptions.include_related_files
      ? await this.findAllRelatedFiles(failure, targetLocation.file_path, repository, validatedOptions)
      : [];

    const relatedContexts = await this.extractRelatedContexts(
      relatedFiles,
      repository,
      validatedOptions
    );

    const bundle = this.createContextBundle(
      failure,
      primaryContext,
      relatedContexts,
      relatedFiles,
      repository
    );

    if (bundle.total_size_bytes > validatedOptions.max_total_size_bytes) {
      throw new ContextExtractorError(
        `Context bundle too large: ${bundle.total_size_bytes} bytes exceeds limit of ${validatedOptions.max_total_size_bytes} bytes`,
        'ANALYSIS_FAILED',
        { 
          failure_id: failure.id,
          size: bundle.total_size_bytes,
          limit: validatedOptions.max_total_size_bytes
        }
      );
    }

    return bundle;
  }

  private extractLineNumberFromError(errorMessage: string | undefined): number | undefined {
    if (!errorMessage) return undefined;
    const patterns = [
      /:(\d+):(\d+)/,  // file:line:column
      /\((\d+),(\d+)\)/, // (line,column)
      /line (\d+)/i,   // "line 123"
    ];

    for (const pattern of patterns) {
      const match = errorMessage.match(pattern);
      if (match) {
        return parseInt(match[1]!, 10);
      }
    }

    return undefined;
  }

  private async extractPrimaryContext(
    location: FailureLocation,
    repository: RepositoryInfo,
    options: ContextExtractionOptions
  ): Promise<CodeContext> {
    const fileContent = await this.fetchFileContent(location.file_path, repository);
    
    if (!fileContent.content && fileContent.content !== '') {
      throw new ContextExtractorError(
        `File content not available: ${location.file_path}`,
        'GITHUB_API_ERROR',
        { file_path: location.file_path }
      );
    }

    const decodedContent = this.decodeFileContent(fileContent);
    const lines = decodedContent.split('\n');
    
    const targetLine = location.line_number || 1;
    const startLine = Math.max(1, targetLine - options.context_lines_before);
    const endLine = Math.min(lines.length, targetLine + options.context_lines_after);
    
    const contextLines = lines.slice(startLine - 1, endLine);
    const contextContent = contextLines.join('\n');

    return {
      file_path: location.file_path,
      start_line: startLine,
      end_line: endLine,
      content: contextContent,
      language: this.detectLanguage(location.file_path),
      encoding: fileContent.encoding || 'utf-8'
    };
  }

  private async findAllRelatedFiles(
    failure: FailureAnalysis,
    primaryFilePath: string,
    repository: RepositoryInfo,
    options: ContextExtractionOptions
  ): Promise<RelatedFile[]> {
    const relatedFiles: RelatedFile[] = [];
    const seenPaths = new Set<string>([primaryFilePath]);

    // First, find files from the error message and stack trace
    const errorPaths = ContextExtractor.parseFilePathsFromError(
      failure.error_message || failure.description,
      failure.stack_trace
    );

    for (const errorPath of errorPaths.slice(0, options.max_related_files)) {
      if (!seenPaths.has(errorPath)) {
        const exists = await this.fileExists(errorPath, repository);
        if (exists) {
          relatedFiles.push({
            file_path: errorPath,
            relation_type: 'dependency',
            confidence: 0.95
          });
          seenPaths.add(errorPath);
        }
      }
    }

    // Then use the original logic for other related files
    const originalRelatedFiles = await this.findRelatedFiles(primaryFilePath, repository, {
      ...options,
      max_related_files: options.max_related_files - relatedFiles.length
    });

    for (const relatedFile of originalRelatedFiles) {
      if (!seenPaths.has(relatedFile.file_path)) {
        relatedFiles.push(relatedFile);
        seenPaths.add(relatedFile.file_path);
      }
    }

    return relatedFiles.slice(0, options.max_related_files);
  }

  private async findRelatedFiles(
    filePath: string,
    repository: RepositoryInfo,
    options: ContextExtractionOptions
  ): Promise<RelatedFile[]> {
    const relatedFiles: RelatedFile[] = [];

    // Find test file
    const testFile = this.findTestFile(filePath);
    if (testFile && relatedFiles.length < options.max_related_files) {
      const exists = await this.fileExists(testFile, repository);
      if (exists) {
        relatedFiles.push({
          file_path: testFile,
          relation_type: 'test',
          confidence: 0.9
        });
      }
    }

    // Find imports from the file content
    if (relatedFiles.length < options.max_related_files) {
      try {
        const imports = await this.extractImports(filePath, repository);
        for (const importPath of imports) {
          if (relatedFiles.length >= options.max_related_files) break;
          
          relatedFiles.push({
            file_path: importPath,
            relation_type: 'import',
            confidence: 0.8
          });
        }
      } catch (error) {
        // Ignore import extraction errors - not critical
      }     
    }

    // Find config files
    if (relatedFiles.length < options.max_related_files) {
      const configFiles = this.findConfigFiles(filePath);
      for (const configFile of configFiles) {
        if (relatedFiles.length >= options.max_related_files) break;
        
        const exists = await this.fileExists(configFile, repository);
        if (exists) {
          relatedFiles.push({
            file_path: configFile,
            relation_type: 'config',
            confidence: 0.6
          });
        }
      }
    }

    return relatedFiles;
  }

  private async extractRelatedContexts(
    relatedFiles: RelatedFile[],
    repository: RepositoryInfo,
    options: ContextExtractionOptions
  ): Promise<CodeContext[]> {
    const contexts: CodeContext[] = [];
    
    // Sort files by confidence and relation type priority
    const sortedFiles = relatedFiles.sort((a, b) => {
      const priorityOrder = { 'dependency': 4, 'test': 3, 'import': 2, 'config': 1 };
      const aPriority = priorityOrder[a.relation_type] || 0;
      const bPriority = priorityOrder[b.relation_type] || 0;
      
      if (aPriority !== bPriority) {
        return bPriority - aPriority; // Higher priority first
      }
      
      return b.confidence - a.confidence; // Higher confidence first
    });

    let totalSize = 0;

    for (const relatedFile of sortedFiles) {
      try {
        const fileContent = await this.fetchFileContent(relatedFile.file_path, repository);
        
        if (!fileContent.content && fileContent.content !== '') continue;

        const decodedContent = this.decodeFileContent(fileContent);
        
        // Smart sizing based on file type and relation
        const lines = decodedContent.split('\n');
        let maxLines: number;
        
        switch (relatedFile.relation_type) {
          case 'dependency':
            maxLines = 200; // Most important, show more
            break;
          case 'test':
            maxLines = 150;
            break;
          case 'import':
            maxLines = 100;
            break;
          case 'config':
            maxLines = 50; // Usually shorter
            break;
          default:
            maxLines = 100;
        }
        
        const includedLines = lines.slice(0, maxLines);
        const contextContent = includedLines.join('\n');
        const contextSize = Buffer.byteLength(contextContent, 'utf8');
        
        // Check if adding this context would exceed size limit
        if (totalSize + contextSize > options.max_total_size_bytes * 0.7) { // Reserve 30% for primary context
          break;
        }

        contexts.push({
          file_path: relatedFile.file_path,
          start_line: 1,
          end_line: includedLines.length,
          content: contextContent,
          language: this.detectLanguage(relatedFile.file_path),
          encoding: fileContent.encoding || 'utf-8'
        });
        
        totalSize += contextSize;
      } catch (error) {
        // Continue with other files if one fails
        continue;
      }
    }

    return contexts;
  }

  private async fetchFileContent(filePath: string, repository: RepositoryInfo): Promise<FileContent> {
    try {
      return await this.githubClient.getFileContent(
        repository.owner,
        repository.name,
        filePath,
        repository.ref
      );
    } catch (error) {
      throw new ContextExtractorError(
        `Failed to fetch file content: ${filePath}`,
        'GITHUB_API_ERROR',
        { file_path: filePath, error }
      );
    }
  }

  private async fileExists(filePath: string, repository: RepositoryInfo): Promise<boolean> {
    try {
      await this.githubClient.getFileContent(
        repository.owner,
        repository.name,
        filePath,
        repository.ref
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  private decodeFileContent(fileContent: FileContent): string {
    if (!fileContent.content && fileContent.content !== '') {
      throw new ContextExtractorError(
        `File content is empty: ${fileContent.path}`,
        'GITHUB_API_ERROR',
        { file_path: fileContent.path }
      );
    }

    if (fileContent.encoding === 'base64') {
      return Buffer.from(fileContent.content, 'base64').toString('utf-8');
    }
    
    return fileContent.content;
  }

  private findTestFile(filePath: string): string | undefined {
    const ext = this.getFileExtension(filePath);
    const basePath = filePath.replace(new RegExp(`\\.${ext}$`), '');
    
    // Common test file patterns
    const testPatterns = [
      `${basePath}.test.${ext}`,
      `${basePath}.spec.${ext}`,
      `${basePath}Test.${ext}`,
      `${basePath}Spec.${ext}`
    ];

    // Check if we're already in a test directory
    if (filePath.includes('/__tests__/') || filePath.includes('/test/')) {
      return undefined;
    }

    // Check for test files in test directories
    const dirname = filePath.substring(0, filePath.lastIndexOf('/'));
    const filename = filePath.substring(filePath.lastIndexOf('/') + 1);
    const baseFilename = filename.replace(new RegExp(`\\.${ext}$`), '');
    
    testPatterns.push(
      `${dirname}/__tests__/${baseFilename}.test.${ext}`,
      `${dirname}/__tests__/${baseFilename}.spec.${ext}`,
      `${dirname}/test/${baseFilename}.test.${ext}`,
      `${dirname}/test/${baseFilename}.spec.${ext}`
    );

    return testPatterns[0]; // Return the most common pattern
  }

  private async extractImports(filePath: string, repository: RepositoryInfo): Promise<string[]> {
    const fileContent = await this.fetchFileContent(filePath, repository);
    
    if (!fileContent.content && fileContent.content !== '') return [];

    const decodedContent = this.decodeFileContent(fileContent);
    const imports: string[] = [];
    const lines = decodedContent.split('\n');
    
    const importPatterns = [
      /import\s+.*\s+from\s+['"](.+)['"];?/g,
      /import\s+['"](.+)['"];?/g,
      /require\(['"](.+)['"]\)/g
    ];

    for (const line of lines) {
      for (const pattern of importPatterns) {
        const matches = line.matchAll(pattern);
        for (const match of matches) {
          const importPath = match[1];
          if (importPath && this.isRelativeImport(importPath)) {
            const resolvedPath = this.resolveImportPath(importPath, filePath);
            if (resolvedPath) {
              imports.push(resolvedPath);
            }
          }
        }
      }
    }

    return imports.slice(0, 5); // Limit to 5 imports
  }

  private findConfigFiles(filePath: string): string[] {
    const configFiles: string[] = [];
    const dirname = filePath.substring(0, filePath.lastIndexOf('/')) || '.';

    // Common config files in the same directory
    const commonConfigs = [
      'package.json',
      'tsconfig.json',
      'jest.config.js',
      'jest.config.ts',
      '.eslintrc.js',
      '.eslintrc.json',
      'webpack.config.js',
      'vite.config.js',
      'vite.config.ts'
    ];

    for (const config of commonConfigs) {
      configFiles.push(`${dirname}/${config}`);
    }

    // Also check root configs
    for (const config of commonConfigs) {
      configFiles.push(config);
    }

    return configFiles;
  }

  private isRelativeImport(importPath: string): boolean {
    return importPath.startsWith('./') || importPath.startsWith('../');
  }

  private resolveImportPath(importPath: string, currentFilePath: string): string | undefined {
    const currentDir = currentFilePath.substring(0, currentFilePath.lastIndexOf('/'));
    
    let resolvedPath = importPath;
    
    if (importPath.startsWith('./')) {
      resolvedPath = `${currentDir}/${importPath.substring(2)}`;
    } else if (importPath.startsWith('../')) {
      const parts = currentDir.split('/');
      const importParts = importPath.split('/');
      
      let upCount = 0;
      for (const part of importParts) {
        if (part === '..') {
          upCount++;
        } else {
          break;
        }
      }
      
      const remainingImportParts = importParts.slice(upCount);
      const baseParts = parts.slice(0, -upCount);
      
      resolvedPath = [...baseParts, ...remainingImportParts].join('/');
    }

    // Add common extensions if missing
    if (!resolvedPath.includes('.')) {
      const currentExt = this.getFileExtension(currentFilePath);
      const possibleExts = ['ts', 'tsx', 'js', 'jsx'];
      
      if (possibleExts.includes(currentExt)) {
        resolvedPath += `.${currentExt}`;
      }
    }

    return resolvedPath;
  }

  private detectLanguage(filePath: string): string | undefined {
    const ext = this.getFileExtension(filePath);
    
    const languageMap: Record<string, string> = {
      'ts': 'typescript',
      'tsx': 'typescript',
      'js': 'javascript',
      'jsx': 'javascript',
      'mjs': 'javascript',
      'cjs': 'javascript',
      'json': 'json',
      'yaml': 'yaml',
      'yml': 'yaml',
      'md': 'markdown',
      'mdx': 'markdown',
      'py': 'python',
      'go': 'go',
      'rs': 'rust',
      'java': 'java',
      'kt': 'kotlin',
      'c': 'c',
      'cpp': 'cpp',
      'cc': 'cpp',
      'cxx': 'cpp',
      'h': 'c',
      'hpp': 'cpp',
      'hxx': 'cpp',
      'cs': 'csharp',
      'php': 'php',
      'rb': 'ruby',
      'swift': 'swift',
      'sh': 'bash',
      'bash': 'bash',
      'zsh': 'zsh',
      'fish': 'fish',
      'ps1': 'powershell',
      'sql': 'sql',
      'html': 'html',
      'htm': 'html',
      'css': 'css',
      'scss': 'scss',
      'sass': 'sass',
      'less': 'less',
      'vue': 'vue',
      'svelte': 'svelte',
      'xml': 'xml',
      'toml': 'toml',
      'ini': 'ini',
      'cfg': 'cfg',
      'conf': 'conf',
      'dockerfile': 'dockerfile'
    };

    // Special case for Dockerfile (no extension)
    if (filePath.toLowerCase().includes('dockerfile')) {
      return 'dockerfile';
    }

    return languageMap[ext];
  }

  private getFileExtension(filePath: string): string {
    const lastDot = filePath.lastIndexOf('.');
    return lastDot !== -1 ? filePath.substring(lastDot + 1) : '';
  }

  private createContextBundle(
    failure: FailureAnalysis,
    primaryContext: CodeContext,
    relatedContexts: CodeContext[],
    relatedFiles: RelatedFile[],
    repository: RepositoryInfo
  ): ContextBundle {
    const totalSize = this.calculateTotalSize(primaryContext, relatedContexts);

    return {
      id: `context_${failure.id}_${Date.now()}`,
      failure_id: failure.id,
      primary_context: primaryContext,
      related_contexts: relatedContexts,
      related_files: relatedFiles,
      total_size_bytes: totalSize,
      extracted_at: new Date().toISOString(),
      repository: {
        owner: repository.owner,
        name: repository.name,
        ref: repository.ref
      }
    };
  }

  private calculateTotalSize(primaryContext: CodeContext, relatedContexts: CodeContext[]): number {
    let total = Buffer.byteLength(primaryContext.content, 'utf8');
    
    for (const context of relatedContexts) {
      total += Buffer.byteLength(context.content, 'utf8');
    }
    
    return total;
  }

}