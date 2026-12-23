import { JSDOM } from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

// The DOM globals must exist before react-dom is loaded.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const load = async (name) => {
  const ns = await import(name);
  return ns.default ?? ns; // CommonJS builds hide their names behind `default`
};
const React = await load('react');
const { createRoot } = await load('react-dom/client');
const RR = await load('react-router');
const h = React.createElement;

let mounts = 0;
let controlRenders = 0;
const navigates = []; // the function returned by useNavigate, one entry per render

// The component from the report: memoized, no props, only uses useNavigate.
const Nav = React.memo(function Nav() {
  navigates.push(RR.useNavigate());
  React.useEffect(() => {
    mounts++;
  }, []);
  return null;
});

// Control: reads the enclosing route, but neither the location nor useNavigate.
// It re-renders only when the route around both components is itself renewed.
const Control = React.memo(function Control() {
  RR.useParams();
  controlRenders++;
  return null;
});

const Where = () => h('p', null, `at ${RR.useLocation().pathname}`);

const content = [h(Nav, { key: 'n' }), h(Control, { key: 'c' }), h(Where, { key: 'w' })];

let app;
if (RR.createMemoryRouter && RR.RouterProvider) {
  const router = RR.createMemoryRouter(
    [
      {
        path: '/',
        element: h('div', null, content, h(RR.Outlet)),
        children: [
          { path: 'a', element: h('i', null, 'A') },
          { path: 'b', element: h('i', null, 'B') },
        ],
      },
    ],
    { initialEntries: ['/a'] },
  );
  app = h(RR.RouterProvider, { router });
} else {
  // Versions that predate data routers.
  app = h(RR.MemoryRouter, { initialEntries: ['/a'] }, content);
}

const container = document.getElementById('root');
createRoot(container).render(app);
await sleep(500);

if (!container.textContent.includes('at /a') || mounts !== 1 || controlRenders === 0) {
  couldNotTell(`initial page did not render: "${container.textContent}", mounts=${mounts}`);
}

const rendersBefore = navigates.length;
const controlBefore = controlRenders;
const navigateBefore = navigates[rendersBefore - 1];
if (typeof navigateBefore !== 'function') couldNotTell('useNavigate did not return a function');

navigateBefore('/b');
await sleep(1500);

if (!container.textContent.includes('at /b')) {
  couldNotTell(`navigation did not happen: "${container.textContent}"`);
}
if (mounts !== 1) couldNotTell(`component was remounted, mounts=${mounts}`);

const extra = navigates.length - rendersBefore;
const controlExtra = controlRenders - controlBefore;
const stable = navigates.every((fn, i) => i < rendersBefore || fn === navigateBefore);
console.log(`after navigating: useNavigate component re-rendered ${extra}x, control ${controlExtra}x`);
console.log(`navigate function stayed the same: ${stable}`);

if (!stable) {
  console.log('BUG: navigation re-rendered the component and gave it a new navigate function');
  process.exit(1);
}
if (extra > 0 && controlExtra === 0) {
  console.log('BUG: useNavigate alone made the memoized component re-render');
  process.exit(1);
}
console.log('OK: useNavigate is stable and causes no re-render of its own');
process.exit(0);
