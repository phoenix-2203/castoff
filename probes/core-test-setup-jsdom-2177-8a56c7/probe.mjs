import { couldNotTell, sleep } from './probe-kit.mjs';
import jsdom from 'jsdom';

const { JSDOM, VirtualConsole } = jsdom;

// Every sheet is valid CSS and starts with a plain rule, so a working parser always yields rules.
const sheets = {
  'sweetalert2-style at-rules': `
    .swal2-popup { color: red; }
    @-webkit-keyframes swal2-show {
      0% { -webkit-transform: scale(0.7); transform: scale(0.7); }
      100% { -webkit-transform: scale(1); transform: scale(1); }
    }
    @supports (-ms-accelerator: true) {
      .swal2-range input { width: 100% !important; }
      .swal2-range output { display: none; }
    }
    @media all and (-ms-high-contrast: none), (-ms-high-contrast: active) {
      .swal2-range input { width: 100% !important; }
      .swal2-range output { display: none; }
    }
    @-moz-document url-prefix() {
      .swal2-close:focus { outline: 2px solid rgba(50, 100, 150, 0.4); }
    }`,
  'nested style rules': `
    .plain { color: red; }
    .card { color: red; &:hover { color: blue; } .title { color: green; } }`,
  'media query nested in a style rule': `
    .plain { color: red; }
    .card { color: red; @media (min-width: 100px) { color: blue; } }`,
  'cascade layer and container query': `
    .plain { color: red; }
    @layer base { .card { color: red; } }
    @container (min-width: 100px) { .card { color: blue; } }`,
};

let cssErrors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => {
  if (/could not parse css/i.test(error.message) || /^css.parsing$/i.test(error.type)) {
    cssErrors.push(error.message);
  } else {
    console.log('unrelated jsdom error:', error.message);
  }
});

const { document } = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
  virtualConsole,
}).window;

async function insert(css) {
  cssErrors = [];
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  await sleep(1200);
  return { errors: cssErrors, rules: style.sheet ? style.sheet.cssRules.length : 0 };
}

const control = await insert('.control { color: red; }');
if (control.errors.length > 0 || control.rules !== 1) {
  couldNotTell(`a trivial stylesheet did not work: ${JSON.stringify(control)}`);
}

let failed = false;
let unprocessed = false;
for (const [name, css] of Object.entries(sheets)) {
  const result = await insert(css);
  console.log(`${name}: ${JSON.stringify(result)}`);
  if (result.errors.length > 0) failed = true;
  else if (result.rules === 0) unprocessed = true;
}

if (failed) {
  console.log('BUG PRESENT: valid CSS was reported as "Could not parse CSS stylesheet"');
  process.exit(1);
}
if (unprocessed) {
  couldNotTell('a stylesheet gave no error but also no rules');
}
console.log('BUG ABSENT: all valid stylesheets were accepted without an error');
process.exit(0);
