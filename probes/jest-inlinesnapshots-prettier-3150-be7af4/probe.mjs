import prettier from 'prettier';
import { couldNotTell, sleep } from './probe-kit.mjs';

const SOURCE = '.foo { color: red; }';
const EXPECTED = '.foo {\n  color: red;\n}\n';

async function format(options) {
  try {
    return { output: await prettier.format(SOURCE, options) };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}

// Setup: the built-in scss parser and its printer work.
const baseline = await format({ parser: 'scss' });
if (baseline.output !== EXPECTED) couldNotTell('built-in scss formatting did not work', baseline);

// Newer versions do not hand the built-in parsers to a custom one; they export them here.
const postcss = await import('prettier/plugins/postcss').catch(() => null);
const builtIn = (postcss?.default ?? postcss)?.parsers?.scss;

// The custom parser: returns a CSS AST and leaves the caller's options.parser alone.
let astType;
const remember = (ast) => {
  astType = ast?.type;
  return ast;
};
function customParser(text, parsers, options) {
  if (typeof parsers?.scss === 'function') {
    return remember(parsers.scss(text, parsers, { ...options, parser: 'scss' }));
  }
  return Promise.resolve(builtIn.parse(text, { ...parsers, parser: 'scss' })).then(remember);
}

// Way 1: the parser is a function, and the printer has to follow from its AST.
const asFunction = await format({ parser: customParser });
const functionAstType = astType;

// Way 2: the custom parser specifies its printer, through `astFormat` in a plugin.
const plugin = {
  languages: [{ name: 'probe-scss', parsers: ['probe-scss'] }],
  parsers: {
    'probe-scss': {
      locStart: (node) => node.source?.startOffset ?? 0,
      locEnd: (node) => node.source?.endOffset ?? SOURCE.length,
      ...builtIn,
      parse: customParser,
      astFormat: 'postcss',
    },
  },
};
const asPlugin = await format({ parser: 'probe-scss', plugins: [plugin] });

await sleep(1500);
console.log('parser function:', asFunction, 'AST type:', functionAstType);
console.log('parser with astFormat:', asPlugin);

if (asFunction.output === EXPECTED || asPlugin.output === EXPECTED) {
  console.log('The custom parser result was printed as CSS: bug absent.');
  process.exit(0);
}
if (functionAstType?.startsWith('css-') && /unknown type: "css-/.test(asFunction.error ?? '')) {
  console.log('The CSS AST went to the JS printer and no printer could be specified: bug present.');
  process.exit(1);
}
couldNotTell('the custom parser failed in some other way');
