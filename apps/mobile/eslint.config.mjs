import globals from 'globals';
import rootConfig from '../../eslint.config.mjs';

export default [
  ...rootConfig,
  {
    files: ['**/*.{js,cjs,ts,tsx}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.jest, __DEV__: 'readonly' },
    },
  },
  {
    files: ['**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Owner trial 2026-12-08: no text is cut with «…» on the phone; a long one wraps.
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='numberOfLines']",
          message: 'No cut text on the phone (owner trial 2026-12-08): let the text wrap.',
        },
      ],
    },
  },
  { ignores: ['.expo/**', 'expo-env.d.ts', 'dist/**'] },
];
