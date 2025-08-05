export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'style',
        'refactor',
        'test',
        'chore',
        'revert',
        'build',
        'ci'
      ]
    ],
    'scope-enum': [
      2,
      'always',
      [
        'core',
        'ai',
        'github',
        'cli',
        'function',
        'docker',
        'ci',
        'deps'
      ]
    ],
    'subject-max-length': [2, 'always', 72],
    'body-max-line-length': [2, 'always', 100]
  }
};