export interface ScoutQuery {
  terms: readonly string[];
  language: string;
}

/** Repos of packages that a small Node script can use, and that many projects have notes about. */
const TESTABLE = [
  'jsdom/jsdom', 'vitest-dev/vitest', 'jestjs/jest', 'facebook/jest', 'typescript-eslint/typescript-eslint', 'microsoft/TypeScript',
  'vitejs/vite', 'rollup/rollup', 'evanw/esbuild', 'webpack/webpack', 'babel/babel', 'prettier/prettier', 'eslint/eslint', 'axios/axios',
  'nodejs/undici', 'testing-library/user-event', 'testing-library/react-testing-library', 'testing-library/dom-testing-library',
  'testing-library/jest-dom', 'facebook/react', 'remix-run/react-router', 'prisma/prisma', 'colinhacks/zod', 'date-fns/date-fns',
  'lodash/lodash', 'sindresorhus/got', 'mswjs/msw', 'nock/nock', 'sinonjs/fake-timers', 'sinonjs/sinon', 'chaijs/chai', 'postcss/postcss',
  'vuejs/core', 'sveltejs/svelte', 'apollographql/apollo-client', 'graphql/graphql-js', 'trpc/trpc', 'TanStack/query', 'TanStack/table',
  'reduxjs/redux-toolkit', 'immerjs/immer', 'yargs/yargs', 'websockets/ws', 'expressjs/express', 'fastify/fastify', 'typeorm/typeorm',
  'sequelize/sequelize', 'Automattic/mongoose', 'knex/knex', 'pinojs/pino', 'swc-project/swc', 'terser/terser', 'sass/dart-sass',
  'capricorn86/happy-dom', 'cheeriojs/cheerio', 'ajv-validator/ajv', 'react-hook-form/react-hook-form', 'emotion-js/emotion',
  'mui/material-ui', 'pmndrs/zustand', 'ReactiveX/rxjs', 'nestjs/nest', 'drizzle-team/drizzle-orm', 'honojs/hono', 'unjs/nitro',
  'markedjs/marked', 'remarkjs/react-markdown', 'syntax-tree/mdast-util-from-markdown', 'isomorphic-git/isomorphic-git', 'moment/luxon',
  'iamkun/dayjs', 'uuidjs/uuid', 'npm/node-semver', 'isaacs/node-glob', 'micromatch/picomatch', 'paulmillr/chokidar', 'tapjs/tapjs',
  'open-telemetry/opentelemetry-js', 'aws/aws-sdk-js-v3', 'googleapis/google-cloud-node', 'firebase/firebase-js-sdk', 'octokit/octokit.js',
] as const;

const PHRASES = [
  'workaround for https://github.com', 'workaround https://github.com', 'work around https://github.com', 'works around https://github.com',
  'until https://github.com', 'remove once https://github.com', 'remove when https://github.com', 'remove after https://github.com',
  'remove this once https://github.com', 'remove this when https://github.com', 'removed once https://github.com', 'removed when https://github.com',
  'once https://github.com', 'after https://github.com', 'blocked by https://github.com', 'waiting for https://github.com',
  'hack for https://github.com', 'temporary fix for https://github.com', 'due to https://github.com', 'because of https://github.com',
  'skip until https://github.com', 'TODO https://github.com', 'FIXME https://github.com', 'HACK https://github.com',
] as const;

const LANGUAGES = ['TypeScript', 'JavaScript', 'TSX'] as const;

/** In the order they are done: first where a small script can most likely show the bug. */
export const SCOUT_QUERIES: readonly ScoutQuery[] = [
  ...['workaround', 'remove', 'until'].flatMap((word) =>
    TESTABLE.map((repo) => ({ terms: [`${repo}/issues`, word], language: 'TypeScript' })),
  ),
  ...PHRASES.flatMap((phrase) => LANGUAGES.map((language) => ({ terms: [phrase], language }))),
  ...['JavaScript', 'TSX'].flatMap((language) =>
    ['workaround', 'remove', 'until'].flatMap((word) => TESTABLE.map((repo) => ({ terms: [`${repo}/issues`, word], language }))),
  ),
  ...['once', 'TODO', 'skip'].flatMap((word) =>
    LANGUAGES.flatMap((language) => TESTABLE.map((repo) => ({ terms: [`${repo}/issues`, word], language }))),
  ),
];
