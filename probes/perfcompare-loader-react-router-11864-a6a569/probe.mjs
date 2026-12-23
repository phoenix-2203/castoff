// Does a component using useLoaderData rerender when a navigation starts,
// while the loader is still pending and its data has not changed?
import { JSDOM } from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

// Loaded after the DOM globals exist, because these packages look for them on import.
const load = async (name) => {
  const module = await import(name);
  return module.default ?? module;
};
const React = await load('react');
const { createRoot } = await load('react-dom/client');
const { createMemoryRouter, RouterProvider, useLoaderData, useNavigation } =
  await load('react-router');

const h = React.createElement;
const renders = []; // the loader data seen by each render of Content

// Shows that the pending navigation reached React. As a child with its own
// subscription, its rerenders do not rerender Content.
function Status() {
  return h('i', null, useNavigation().state);
}

function Content() {
  const { results } = useLoaderData();
  renders.push(results);
  return h('div', null, h('p', null, results), h(Status));
}

let loads = 0;
let finishLoad;
const router = createMemoryRouter([
  {
    path: '/',
    element: h(Content),
    loader() {
      loads += 1;
      if (loads === 1) return { results: 'first' };
      return new Promise((resolve) => {
        finishLoad = () => resolve({ results: 'second' });
      });
    },
  },
]);

const container = document.getElementById('root');
const text = (selector) => container.querySelector(selector)?.textContent;

createRoot(container).render(h(RouterProvider, { router }));
await sleep(1000);
if (text('p') !== 'first' || text('i') !== 'idle') {
  couldNotTell(`the first page did not render: ${container.innerHTML}`);
}

// Reload the same page, and look while its loader is still pending.
const before = renders.length;
router.navigate('/');
await sleep(1500);
if (loads !== 2 || text('p') !== 'first' || text('i') !== 'loading') {
  couldNotTell(`no pending navigation was seen: loads=${loads}, ${container.innerHTML}`);
}
const spurious = renders.length - before;

// The component must still pick up the new data once it arrives.
finishLoad();
await sleep(1500);
console.log('renders saw:', renders, '- rerenders while the loader was pending:', spurious);
if (text('p') !== 'second' || text('i') !== 'idle') {
  couldNotTell(`the new data did not render: ${container.innerHTML}`);
}

if (spurious > 0) {
  console.log('BUG PRESENT: rerendered at navigation start with unchanged data');
  process.exit(1);
}
console.log('BUG ABSENT: rerendered only once the data changed');
process.exit(0);
