import { createRequire } from 'node:module';
import { couldNotTell, sleep } from './probe-kit.mjs';

// require() because 'react-dom/server' has no ESM-resolvable subpath in older releases.
const require = createRequire(import.meta.url);
const React = require('react');
const hasUseId = typeof React.useId === 'function';

// An older react can be installed next to a newer react-dom, which then lacks the shared
// slots it keeps its own render state in. Add empty ones before react-dom loads. They only
// let it render: they neither make ids nor affect them.
if (!hasUseId) {
  const shared = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  if (!shared) couldNotTell('this react has no slots to share with react-dom');
  shared.ReactCurrentDispatcher ??= { current: null };
  shared.ReactCurrentBatchConfig ??= { transition: null };
  shared.ReactCurrentActQueue ??= { current: null };
  shared.ReactDebugCurrentFrame ??= { getCurrentStack: null, getStackAddendum: () => '' };
}
const { renderToString } = require('react-dom/server');
const { hydrateRoot } = require('react-dom/client');

// Each call is a fresh load of the app's module: one on the server, one in the browser.
function loadApp() {
  let fieldCounter = 0;
  const ids = {};
  // Fields render no markup, so the client needs no real DOM to hydrate.
  function BuiltInField({ name }) {
    ids[name] = React.useId();
    return null;
  }
  // The component from the report, for a React without its own id generator.
  class CounterField extends React.Component {
    constructor(props) {
      super(props);
      this.state = { inputId: 'field-' + ++fieldCounter };
    }
    render() {
      ids[this.props.name] = this.state.inputId;
      return null;
    }
  }
  const Field = hasUseId ? BuiltInField : CounterField;
  // An array, because older releases have no React.Fragment.
  const App = () => [
    React.createElement(Field, { key: 'first', name: 'first' }),
    React.createElement(Field, { key: 'second', name: 'second' }),
  ];
  return { ids, element: () => React.createElement(App) };
}

const isUsable = ({ first, second }) => Boolean(first && second && first !== second);

// The server process handles several requests; the browser receives the last one.
const server = loadApp();
for (let request = 0; request < 3; request++) renderToString(server.element());
const serverIds = { ...server.ids };
console.log('built-in id generator:', hasUseId);
console.log('server ids:', serverIds);
if (!isUsable(serverIds)) couldNotTell('server render did not give two unique ids');

// The few DOM pieces React touches when hydrating an empty container.
globalThis.window = { HTMLIFrameElement: class {} };
const ownerDocument = { nodeType: 9, nodeName: '#document', addEventListener() {} };
const container = {
  nodeType: 1,
  nodeName: 'DIV',
  tagName: 'DIV',
  namespaceURI: 'http://www.w3.org/1999/xhtml',
  ownerDocument,
  firstChild: null,
  lastChild: null,
  textContent: '',
  addEventListener() {},
};

const client = loadApp();
hydrateRoot(container, client.element(), {
  onRecoverableError: (error) => couldNotTell('hydration did not work', error),
});
await sleep(1500);

console.log('client ids:', client.ids);
if (!isUsable(client.ids)) couldNotTell('client mount did not give two unique ids');

if (client.ids.first === serverIds.first && client.ids.second === serverIds.second) {
  console.log('bug absent: ids match between server render and client mount');
  process.exit(0);
}
console.log('bug present: ids differ between server render and client mount');
process.exit(1);
